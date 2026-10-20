import { randomUUID } from "node:crypto";

import { auditLog, device, platformAuditLog, session, user } from "@attendai/db/schema";
import type { RosterPayload } from "@attendai/shared/contracts/device";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { cleanKioskCss } from "@/server/kiosk-css";
import { adminCheckValid, issueAdminCheck, type PlatformActor } from "@/server/platform";
import { checkLogo, contrastWithWhite, updateBranding } from "@/server/services/branding";
import { authenticateDevice, buildRoster } from "@/server/services/devices";
import {
	getOrganisationDetail,
	listOrganisations,
	restoreOrganisation,
	revokeDeviceAsAdmin,
	signOutEverywhere,
	suspendOrganisation,
} from "@/server/services/platform-admin";
import { db } from "@/services";

import {
	createFixture,
	decodeJws,
	deviceRequest,
	expectCode,
	pairTestDevice,
	type TestOrgFixture,
} from "./helpers";

const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;

let a: TestOrgFixture;
let support: PlatformActor;

beforeAll(async () => {
	a = await createFixture("Juliet", 1);
	const userId = randomUUID();
	await db.insert(user).values({
		id: userId,
		name: "Sam Support",
		email: `support-${userId.slice(0, 8)}@example.test`,
		emailVerified: true,
		createdAt: new Date(),
		updatedAt: new Date(),
	});
	support = { userId, name: "Sam Support", email: "support@example.test", sessionId: "support-session" };
});

describe("kiosk CSS", () => {
	it("keeps cosmetic rules and strips comments", () => {
		const { css, errors } = cleanKioskCss("/* hi */ .kiosk-header { background: #0f2a24; color: white; }");
		expect(errors).toEqual([]);
		expect(css).toContain("background: #0f2a24");
		expect(css).not.toContain("/*");
	});

	it.each([
		[".kiosk-main { background: url(https://evil.test/a.png) }", /can't load files/],
		["@import 'https://evil.test/x.css';", /@import isn't allowed/],
		[".kiosk-main { display: none }", /display isn't allowed/],
		[".kiosk-main { opacity: 0 }", /opacity isn't allowed/],
		["body { color: red }", /selector "body"/],
		[".a { --primary: red }", /Custom properties/],
		["@font-face { font-family: x }", /@font-face isn't allowed/],
		[".a { color: red", /syntax error/],
	])("refuses %s", (input, message) => {
		const { css, errors } = cleanKioskCss(input);
		expect(css).toBe("");
		expect(errors.join(" ")).toMatch(message);
	});
});

describe("branding", () => {
	it("checks colour contrast and logo contents", () => {
		expect(contrastWithWhite("#1f6f5c")).toBeGreaterThan(4.5);
		expect(contrastWithWhite("#ffe066")).toBeLessThan(4.5);
		expect(checkLogo(PNG)).toBeNull();
		expect(checkLogo("data:image/png;base64,PHN2Zz48L3N2Zz4=")).toMatch(/isn't the image type/);
		expect(checkLogo("data:image/svg+xml;base64,PHN2Zz4=")).toMatch(/PNG, JPEG or WebP/);
	});

	it("only lets owners and administrators change it", async () => {
		await expectCode(updateBranding(a.org.tutor, { kioskWelcome: "Hello" }), "forbidden");
		await expectCode(updateBranding(a.org.admin, { brandColour: "#ffe066" }), "bad_request");
		await expectCode(updateBranding(a.org.admin, { kioskCss: ".a { display: none }" }), "bad_request");
	});

	it("reaches devices in the signed roster", async () => {
		await updateBranding(a.org.owner, {
			brandColour: "#1F6F5C",
			logoDataUrl: PNG,
			kioskWelcome: "Welcome to Juliet",
			kioskCss: ".kiosk-header { background: #0f2a24; }",
		});
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { payload } = decodeJws<RosterPayload>((await buildRoster(kiosk)).jws);
		expect(payload.settings.branding).toEqual({
			colour: "#1f6f5c",
			logo: PNG,
			welcome: "Welcome to Juliet",
			css: ".kiosk-header { background: #0f2a24; }",
		});
	});
});

describe("service admin", () => {
	it("binds the password check to one session and expires it", () => {
		const now = Date.now();
		const { value } = issueAdminCheck("session-1", now);
		expect(adminCheckValid(value, "session-1", now)).toBe(true);
		expect(adminCheckValid(value, "session-2", now)).toBe(false);
		expect(adminCheckValid(value, "session-1", now + 31 * 60_000)).toBe(false);
		expect(adminCheckValid(`${value}x`, "session-1", now)).toBe(false);
		expect(adminCheckValid(undefined, "session-1", now)).toBe(false);
	});

	it("lists organisations with counts", async () => {
		const rows = await listOrganisations("Juliet");
		const row = rows.find((r) => r.id === a.org.organizationId);
		expect(row?.members).toBe(3);
		expect(row?.suspendedAt).toBeNull();
	});

	it("suspends an organisation, which stops its devices syncing, then restores it", async () => {
		const { credential } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await suspendOrganisation(support, a.org.organizationId, "Unpaid invoice");
		expect((await getOrganisationDetail(a.org.organizationId)).suspendedReason).toBe("Unpaid invoice");
		await expectCode(authenticateDevice(deviceRequest(credential)), "organisation_suspended");
		await restoreOrganisation(support, a.org.organizationId);
		await expect(authenticateDevice(deviceRequest(credential))).resolves.toBeTruthy();
		const actions = await db
			.select({ action: platformAuditLog.action })
			.from(platformAuditLog)
			.where(eq(platformAuditLog.organizationId, a.org.organizationId));
		expect(actions.map((r) => r.action)).toEqual(
			expect.arrayContaining(["organisation.suspended", "organisation.restored"]),
		);
	});

	it("signs a member out everywhere", async () => {
		const target = a.org.tutor.userId;
		for (const n of [1, 2]) {
			await db.insert(session).values({
				id: randomUUID(),
				userId: target,
				token: `token-${randomUUID()}-${n}`,
				expiresAt: new Date(Date.now() + 86_400_000),
				createdAt: new Date(),
				updatedAt: new Date(),
			});
		}
		expect(await signOutEverywhere(support, a.org.organizationId, target)).toBe(2);
		expect(await db.select().from(session).where(eq(session.userId, target))).toHaveLength(0);
		await expectCode(signOutEverywhere(support, a.org.organizationId, randomUUID()), "not_found");
	});

	it("revokes a device and tells the organisation's own audit trail", async () => {
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await revokeDeviceAsAdmin(support, kiosk.id);
		const [row] = await db.select().from(device).where(eq(device.id, kiosk.id));
		expect(row?.status).toBe("revoked");
		const [entry] = await db
			.select()
			.from(auditLog)
			.where(and(eq(auditLog.entityId, kiosk.id), eq(auditLog.action, "device.revoked")));
		expect(entry?.actorName).toBe("AttendAI support");
	});
});
