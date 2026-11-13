import type { RosterPayload } from "@attendai/shared/contracts/device";
import { beforeAll, describe, expect, it } from "vitest";

import { verifySecret } from "@/server/crypto";
import {
	buildRoster,
	getKioskAccess,
	hasKioskPassphrase,
	setKioskPassphrase,
} from "@/server/services/devices";
import { listMembers } from "@/server/services/organisation";

import { createFixture, decodeJws, expectCode, pairTestDevice, type TestOrgFixture } from "./helpers";

let a: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("India", 1);
});

describe("personal kiosk passphrases", () => {
	it("refuses short or obvious passphrases", async () => {
		await expectCode(setKioskPassphrase(a.org.owner, "short"), "bad_request");
		await expectCode(setKioskPassphrase(a.org.owner, "password"), "bad_request");
		expect(await hasKioskPassphrase(a.org.owner.memberId)).toBe(false);
	});

	it("sends each person's own passphrase hash to the device, never the passphrase", async () => {
		await setKioskPassphrase(a.org.owner, "owner opens the tools");
		await setKioskPassphrase(a.org.admin, "admin has other words");
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { jws } = await buildRoster(kiosk);
		const { payload } = decodeJws<RosterPayload>(jws);
		const owner = payload.staff.find((s) => s.memberId === a.org.owner.memberId);
		const admin = payload.staff.find((s) => s.memberId === a.org.admin.memberId);
		expect(owner?.pinVerifier).toMatch(/^\$argon2id\$/);
		expect(jws).not.toContain("owner opens the tools");
		expect(await verifySecret("owner opens the tools", owner?.pinVerifier ?? "")).toBe(true);
		expect(await verifySecret("admin has other words", owner?.pinVerifier ?? "")).toBe(false);
		expect(await verifySecret("admin has other words", admin?.pinVerifier ?? "")).toBe(true);
	});

	it("removes the passphrase from the next roster", async () => {
		await setKioskPassphrase(a.org.admin, null);
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { payload } = decodeJws<RosterPayload>((await buildRoster(kiosk)).jws);
		expect(payload.staff.find((s) => s.memberId === a.org.admin.memberId)?.pinVerifier).toBeNull();
	});
});

describe("staff IDs", () => {
	it("every member has one, without needing a passphrase, and it stays the same", async () => {
		const before = await getKioskAccess(a.org.tutor);
		expect(before).toMatchObject({ hasPassphrase: false });
		expect(before.staffCode).toMatch(/^\d{6}$/);
		const set = await setKioskPassphrase(a.org.tutor, "tutor has own words");
		expect(set?.staffCode).toBe(before.staffCode);
		await setKioskPassphrase(a.org.tutor, null);
		expect((await getKioskAccess(a.org.tutor)).staffCode).toBe(before.staffCode);
	});

	it("are unique within the organisation and shown on Members", async () => {
		const members = await listMembers(a.org.owner);
		const ids = members.map((m) => m.staffId);
		expect(ids.every((id) => /^\d{6}$/.test(id ?? ""))).toBe(true);
		expect(new Set(ids).size).toBe(ids.length);
		expect(members.find((m) => m.memberId === a.org.tutor.memberId)?.staffId).toBe(
			(await getKioskAccess(a.org.tutor)).staffCode,
		);
	});

	it("reach devices with each staff member", async () => {
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { payload } = decodeJws<RosterPayload>((await buildRoster(kiosk)).jws);
		expect(payload.staff.find((s) => s.memberId === a.org.tutor.memberId)?.staffCode).toBe(
			(await getKioskAccess(a.org.tutor)).staffCode,
		);
	});
});
