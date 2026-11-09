import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";

import {
	consentRecord,
	device,
	faceKeyWrap,
	faceTemplateBlob,
	student,
	studentEnrolment,
} from "@attendai/db/schema";
import { CONSENT_NOTICE_SHARING_VERSION } from "@attendai/shared/consent";
import {
	type FaceTemplateUpload,
	heartbeatSchema,
	type RosterPayload,
} from "@attendai/shared/contracts/device";
import { and, desc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { createConsentLink, respondToConsentLink, viewConsentLink } from "@/server/services/consent";
import {
	authenticateDevice,
	buildRoster,
	heartbeat,
	listDevices,
	revokeDevice,
} from "@/server/services/devices";
import {
	deleteFaceTemplatesFromDevice,
	keyFingerprint,
	setDeviceSharing,
	setFaceSharing,
	sharedKioskCount,
	uploadFaceTemplates,
	uploadFaceWraps,
} from "@/server/services/face-sharing";
import { recordConsent, setArchived } from "@/server/services/students";
import { db } from "@/services";

import {
	createFixture,
	decodeJws,
	deviceRequest,
	expectCode,
	pairTestDevice,
	type TestOrgFixture,
} from "./helpers";

type Kiosk = { id: string; credential: string; publicKey: string };

let a: TestOrgFixture;
let b: TestOrgFixture;
let kioskA: Kiosk;
let kioskB: Kiosk;
let outsider: Kiosk;

function x25519Public(): string {
	const { publicKey } = generateKeyPairSync("x25519");
	return publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
}

const b64 = (bytes: number) => randomBytes(bytes).toString("base64");

async function fresh(kiosk: Kiosk) {
	return authenticateDevice(deviceRequest(kiosk.credential));
}

async function beat(kiosk: Kiosk, extra: Record<string, unknown> = {}) {
	return heartbeat(
		await fresh(kiosk),
		heartbeatSchema.parse({
			softwareVersion: "0.0.0",
			platform: "test",
			pendingCount: 0,
			camera: { status: "ready", name: null },
			clockTrusted: true,
			sharingPublicKey: kiosk.publicKey,
			...extra,
		}),
	);
}

async function roster(kiosk: Kiosk) {
	return decodeJws<RosterPayload>((await buildRoster(await fresh(kiosk))).jws).payload;
}

async function newKiosk(fixture: TestOrgFixture): Promise<Kiosk> {
	const paired = await pairTestDevice(fixture.org.owner, [fixture.assignedGroup.id]);
	const kiosk = { id: paired.device.id, credential: paired.credential, publicKey: x25519Public() };
	await beat(kiosk);
	return kiosk;
}

function upload(studentId: string, deviceIds: string[], version = randomUUID()): FaceTemplateUpload {
	return {
		studentId,
		version,
		nonce: b64(12),
		ciphertext: b64(600),
		wraps: deviceIds.map((deviceId) => ({ deviceId, ephemeral: x25519Public(), sealed: b64(60) })),
	};
}

async function agreeWithSharing(studentId: string) {
	const { url } = await createConsentLink(a.org.owner, studentId);
	const token = url.split("/consent/")[1] ?? "";
	await respondToConsentLink(token, { action: "granted", adult: true, understood: true, sharing: true });
	return token;
}

beforeAll(async () => {
	a = await createFixture("Sierra", 6);
	b = await createFixture("Tango", 1);
	kioskA = await newKiosk(a);
	kioskB = await newKiosk(a);
	outsider = await newKiosk(b);
});

describe("turning sharing on", () => {
	it("keeps each kiosk's public key and shows its fingerprint", async () => {
		const devices = await listDevices(a.org.admin);
		const row = devices.find((d) => d.id === kioskA.id);
		expect(row?.sharingFingerprint).toBe(keyFingerprint(kioskA.publicKey));
		expect(row?.sharingFingerprint).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
		expect(row).not.toHaveProperty("sharingPublicKey");
	});

	it("is off by default and needs the impact assessment confirmed", async () => {
		expect((await roster(kioskA)).faceSharing.enabled).toBe(false);
		await expectCode(setDeviceSharing(a.org.admin, kioskA.id, true), "conflict");
		await expectCode(setFaceSharing(a.org.admin, { enabled: true }), "bad_request");
		await expectCode(setFaceSharing(a.org.tutor, { enabled: true, assessmentConfirmed: true }), "forbidden");
		await setFaceSharing(a.org.admin, { enabled: true, assessmentConfirmed: true });
	});

	it("shares only with kiosks an admin approved", async () => {
		expect((await roster(kioskA)).faceSharing.enabled).toBe(false);
		await expectCode(setDeviceSharing(a.org.tutor, kioskA.id, true), "forbidden");
		await expectCode(setDeviceSharing(a.org.admin, outsider.id, true), "not_found");
		await setDeviceSharing(a.org.admin, kioskA.id, true);
		await setDeviceSharing(a.org.admin, kioskB.id, true);
		const sharing = (await roster(kioskA)).faceSharing;
		expect(sharing.enabled).toBe(true);
		expect(sharing.recipients.map((r) => r.deviceId).sort()).toEqual([kioskA.id, kioskB.id].sort());
	});
});

describe("templates", () => {
	it("are refused for students who haven't agreed to sharing", async () => {
		const target = a.students[0]?.id ?? "";
		await recordConsent(a.org.owner, target, { action: "granted", confirmAdult: true, evidence: "Form 1" });
		const payload = await roster(kioskA);
		expect(payload.students.find((s) => s.id === target)?.shareFace).toBe(false);
		await expectCode(
			uploadFaceTemplates(await fresh(kioskA), upload(target, [kioskA.id, kioskB.id])),
			"conflict",
		);
	});

	it("reach the other approved kiosk, sealed to it, and nobody else", async () => {
		const target = a.students[1]?.id ?? "";
		const token = await agreeWithSharing(target);
		expect(await viewConsentLink(token)).toMatchObject({ sharingOffered: true, sharing: true });
		const [record] = await db
			.select()
			.from(consentRecord)
			.where(eq(consentRecord.studentId, target))
			.orderBy(desc(consentRecord.createdAt));
		expect(record).toMatchObject({ coversSharing: true, noticeVersion: CONSENT_NOTICE_SHARING_VERSION });
		expect((await roster(kioskA)).students.find((s) => s.id === target)?.shareFace).toBe(true);

		const body = upload(target, [kioskA.id, kioskB.id, outsider.id, "not-a-device"]);
		expect(await uploadFaceTemplates(await fresh(kioskA), body)).toEqual({ kiosks: 2 });
		expect(await sharedKioskCount(a.org.organizationId, target)).toBe(2);

		const received = (await roster(kioskB)).faceSharing.templates.find((t) => t.studentId === target);
		const mine = body.wraps.find((w) => w.deviceId === kioskB.id);
		expect(received).toMatchObject({
			version: body.version,
			ciphertext: body.ciphertext,
			ephemeral: mine?.ephemeral,
			sealed: mine?.sealed,
		});
		expect((await roster(outsider)).faceSharing.templates).toEqual([]);
		await expectCode(uploadFaceTemplates(await fresh(outsider), body), "conflict");
	});

	it("are passed on to a kiosk approved later by one that holds the key", async () => {
		const target = a.students[1]?.id ?? "";
		const late = await newKiosk(a);
		await setDeviceSharing(a.org.admin, late.id, true);
		expect((await roster(late)).faceSharing.templates.find((t) => t.studentId === target)).toBeUndefined();

		const requests = (await roster(kioskB)).faceSharing.wrapRequests.filter((r) => r.studentId === target);
		expect(requests.map((r) => r.deviceId)).toEqual([late.id]);
		const wrap = { ...requests[0], ephemeral: x25519Public(), sealed: b64(60) } as const;
		// The new kiosk can't hand itself a key it never had.
		expect(
			await uploadFaceWraps(await fresh(late), {
				wraps: [{ ...wrap, studentId: target, version: wrap.version, deviceId: late.id }],
			}),
		).toEqual({ accepted: 0 });
		expect(
			await uploadFaceWraps(await fresh(kioskB), {
				wraps: [
					{
						studentId: target,
						version: wrap.version,
						deviceId: late.id,
						ephemeral: wrap.ephemeral,
						sealed: wrap.sealed,
					},
				],
			}),
		).toEqual({ accepted: 1 });
		expect((await roster(late)).faceSharing.templates.find((t) => t.studentId === target)?.sealed).toBe(
			wrap.sealed,
		);
		expect((await roster(kioskB)).faceSharing.wrapRequests.filter((r) => r.studentId === target)).toEqual([]);
	});

	it("are deleted when the student stops sharing, and kiosks stop receiving them", async () => {
		const target = a.students[2]?.id ?? "";
		const token = await agreeWithSharing(target);
		await uploadFaceTemplates(await fresh(kioskA), upload(target, [kioskA.id, kioskB.id]));
		expect(await respondToConsentLink(token, { action: "sharing", sharing: false })).toEqual({
			consent: true,
			sharing: false,
		});
		expect(await db.select().from(faceTemplateBlob).where(eq(faceTemplateBlob.studentId, target))).toEqual(
			[],
		);
		const payload = await roster(kioskB);
		expect(payload.faceSharing.templates.find((t) => t.studentId === target)).toBeUndefined();
		expect(payload.students.find((s) => s.id === target)).toMatchObject({
			biometricConsent: true,
			shareFace: false,
		});
	});

	it("are deleted on withdrawal, archiving, and a kiosk deleting the enrolment", async () => {
		const [w, r, d] = [a.students[3]?.id ?? "", a.students[4]?.id ?? "", a.students[5]?.id ?? ""];
		for (const id of [w, r, d]) {
			await agreeWithSharing(id);
			await uploadFaceTemplates(await fresh(kioskA), upload(id, [kioskA.id, kioskB.id]));
		}
		await recordConsent(a.org.tutor, w, { action: "withdrawn" });
		await setArchived(a.org.owner, r, true);
		expect(await deleteFaceTemplatesFromDevice(await fresh(kioskB), { studentId: d })).toEqual({
			deleted: true,
		});
		for (const id of [w, r, d]) {
			expect(await db.select().from(faceTemplateBlob).where(eq(faceTemplateBlob.studentId, id))).toEqual([]);
		}
		const [row] = await db.select().from(student).where(eq(student.id, w));
		expect(row).toMatchObject({ biometricConsent: false, consentCoversSharing: false });
	});
});

describe("kiosk keys", () => {
	it("a new key on a kiosk drops its approval and its sealed keys", async () => {
		const target = a.students[1]?.id ?? "";
		kioskB.publicKey = x25519Public();
		await beat(kioskB);
		const [row] = await db.select().from(device).where(eq(device.id, kioskB.id));
		expect(row?.sharingApprovedAt).toBeNull();
		expect(
			await db
				.select()
				.from(faceKeyWrap)
				.where(and(eq(faceKeyWrap.deviceId, kioskB.id), eq(faceKeyWrap.studentId, target))),
		).toEqual([]);
		expect((await roster(kioskB)).faceSharing.enabled).toBe(false);
	});

	it("revoking a kiosk removes its sealed keys", async () => {
		const target = a.students[1]?.id ?? "";
		await revokeDevice(a.org.admin, kioskA.id);
		expect(await db.select().from(faceKeyWrap).where(eq(faceKeyWrap.deviceId, kioskA.id))).toEqual([]);
		expect(await sharedKioskCount(a.org.organizationId, target)).toBe(1);
	});

	it("records enrolments the kiosk reports", async () => {
		const target = a.students[0]?.id ?? "";
		await beat(outsider, {
			audit: [
				{
					id: randomUUID(),
					action: "template_enrolled",
					actorMemberId: null,
					at: new Date().toISOString(),
					detail: { studentId: b.students[0]?.id, modelId: "sface-2021dec" },
				},
				// Another organisation's student is ignored.
				{
					id: randomUUID(),
					action: "template_enrolled",
					actorMemberId: null,
					at: new Date().toISOString(),
					detail: { studentId: target, modelId: "sface-2021dec" },
				},
			],
		});
		const rows = await db.select().from(studentEnrolment).where(eq(studentEnrolment.deviceId, outsider.id));
		expect(rows.map((r) => r.studentId)).toEqual([b.students[0]?.id]);
	});
});

describe("turning sharing off", () => {
	it("deletes every shared template in the organisation", async () => {
		await setFaceSharing(a.org.owner, { enabled: false });
		expect(
			await db
				.select()
				.from(faceTemplateBlob)
				.where(eq(faceTemplateBlob.organizationId, a.org.organizationId)),
		).toEqual([]);
	});
});
