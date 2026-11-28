import { createPrivateKey, createPublicKey, verify } from "node:crypto";

import { attendanceEvent, device, deviceGroup, devicePairingCode } from "@attendai/db/schema";
import type { RosterPayload } from "@attendai/shared/contracts/device";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { normaliseCode, sha256 } from "@/server/crypto";
import { reviewQueue } from "@/server/services/attendance";
import {
	authenticateDevice,
	buildRoster,
	createRecoveryCode,
	pairDevice,
	recoverEvents,
	revokeDevice,
} from "@/server/services/devices";
import { setPin } from "@/server/services/students";
import { db } from "@/services";

import {
	createFixture,
	decodeJws,
	deviceEvent,
	deviceRequest,
	expectCode,
	pairTestDevice,
	type TestOrgFixture,
} from "./helpers";

let a: TestOrgFixture;
let b: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("Charlie", 4);
	b = await createFixture("Delta", 2);
});

describe("pairing", () => {
	it("turns a valid code into an active device with a credential", async () => {
		const { device: paired, credential, response } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		expect(paired.status).toBe("active");
		expect(paired.organizationId).toBe(a.org.organizationId);
		expect(credential).toMatch(new RegExp(`^adc_${paired.id}_`));
		expect(paired.credentialHash).toBe(sha256(credential));
		expect(response.signingKeys).toHaveLength(1);
		const groups = await db.select().from(deviceGroup).where(eq(deviceGroup.deviceId, paired.id));
		expect(groups.map((g) => g.groupId)).toEqual([a.assignedGroup.id]);
	});

	it("rejects a code that was already used", async () => {
		const { code } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await expectCode(
			pairDevice({ code, name: "Second", platform: "test", softwareVersion: "0.0.0", models: {} }),
			"invalid_code",
		);
	});

	it("rejects an expired code", async () => {
		const code = "EXPD-2345";
		await db.insert(devicePairingCode).values({
			organizationId: a.org.organizationId,
			codeHash: sha256(normaliseCode(code)),
			groupIds: [a.assignedGroup.id],
			expiresAt: new Date(Date.now() - 60_000),
		});
		await expectCode(
			pairDevice({ code, name: "Late", platform: "test", softwareVersion: "0.0.0", models: {} }),
			"invalid_code",
		);
	});
});

describe("revocation and recovery", () => {
	it("refuses a revoked device and accepts quarantined events once with a recovery code", async () => {
		const { device: target, credential } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await expectCode(createRecoveryCode(a.org.owner, target.id), "conflict");

		await revokeDevice(a.org.owner, target.id);
		await expectCode(authenticateDevice(deviceRequest(credential)), "device_revoked");

		const { code } = await createRecoveryCode(a.org.owner, target.id);
		const events = [
			deviceEvent(a.session.id, a.students[0]?.id ?? ""),
			deviceEvent(a.session.id, a.students[1]?.id ?? ""),
		];
		await expect(recoverEvents({ deviceId: target.id, recoveryCode: code, events })).resolves.toEqual({
			accepted: 2,
		});
		const stored = await db
			.select()
			.from(attendanceEvent)
			.where(
				inArray(
					attendanceEvent.eventId,
					events.map((e) => e.eventId),
				),
			);
		expect(stored).toHaveLength(2);
		for (const row of stored) {
			expect(row.outcome).toBe("pending_review");
			expect(row.recovered).toBe(true);
			expect(row.deviceId).toBe(target.id);
		}
		const queue = await reviewQueue(a.org.admin);
		expect(queue.map((q) => q.eventId)).toEqual(expect.arrayContaining(events.map((e) => e.eventId)));

		await expectCode(
			recoverEvents({
				deviceId: target.id,
				recoveryCode: code,
				events: [deviceEvent(a.session.id, a.students[2]?.id ?? "")],
			}),
			"invalid_code",
		);
	});

	it("lets only one of two simultaneous uploads use a recovery code", async () => {
		const { device: target } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await revokeDevice(a.org.owner, target.id);
		const { code } = await createRecoveryCode(a.org.owner, target.id);
		const upload = (studentId: string) =>
			recoverEvents({
				deviceId: target.id,
				recoveryCode: code,
				events: [deviceEvent(a.session.id, studentId)],
			});
		const results = await Promise.allSettled([
			upload(a.students[0]?.id ?? ""),
			upload(a.students[1]?.id ?? ""),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
	});

	it("does not accept a recovery code for a different device", async () => {
		const first = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const second = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await revokeDevice(a.org.owner, first.device.id);
		const { code } = await createRecoveryCode(a.org.owner, first.device.id);
		await expectCode(
			recoverEvents({ deviceId: second.device.id, recoveryCode: code, events: [] }),
			"invalid_code",
		);
	});
});

describe("signed roster", () => {
	it("verifies with the pinned public key and only carries this device's students and PINs", async () => {
		const assigned = a.students[0]?.id ?? "";
		await setPin(a.org.owner, assigned, "482916");
		await setPin(a.org.owner, a.otherStudent.id, "739204");
		await setPin(b.org.owner, b.students[0]?.id ?? "", "615283");

		const { device: kiosk, response } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { jws, version } = await buildRoster(kiosk);
		const { header, payload, parts } = decodeJws<RosterPayload>(jws);

		expect(header).toMatchObject({
			alg: "EdDSA",
			typ: "attendai.roster+jws",
			kid: response.signingKeys[0]?.kid,
		});
		const pinned = createPublicKey({
			key: { kty: "OKP", crv: "Ed25519", x: response.signingKeys[0]?.publicKey ?? "" },
			format: "jwk",
		});
		const fromEnvironment = createPublicKey(
			createPrivateKey({
				key: Buffer.from(process.env.DEVICE_SIGNING_KEY ?? "", "base64"),
				format: "der",
				type: "pkcs8",
			}),
		);
		const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
		const signature = Buffer.from(parts[2] ?? "", "base64url");
		expect(verify(null, signed, pinned, signature)).toBe(true);
		expect(verify(null, signed, fromEnvironment, signature)).toBe(true);
		expect(verify(null, Buffer.from(`${parts[0]}.${parts[1]}x`), pinned, signature)).toBe(false);

		expect(payload.typ).toBe("attendai.roster");
		expect(payload.deviceId).toBe(kiosk.id);
		expect(payload.organizationId).toBe(a.org.organizationId);
		expect(payload.rosterVersion).toBe(version);

		const expected = new Set(payload.sessions.flatMap((s) => s.expectedStudentIds));
		expect(payload.sessions.map((s) => s.id)).toEqual([a.session.id]);
		expect(new Set(payload.students.map((s) => s.id))).toEqual(expected);
		expect(expected).toEqual(new Set(a.students.map((s) => s.id)));

		const withPins = payload.students.filter((s) => s.pin);
		expect(withPins.map((s) => s.id)).toEqual([assigned]);
		expect(withPins[0]?.pin?.verifier).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

		const raw = JSON.stringify(payload);
		expect(raw).not.toContain(a.otherStudent.id);
		expect(raw).not.toContain(b.org.organizationId);
		for (const s of b.students) expect(raw).not.toContain(s.id);
		expect(payload.staff.map((s) => s.memberId)).not.toContain(b.org.owner.memberId);
		expect(payload.staff.map((s) => s.memberId)).toEqual(
			expect.arrayContaining([a.org.owner.memberId, a.org.tutor.memberId]),
		);

		const again = await buildRoster(kiosk);
		expect(again.version).toBe(version);
	});

	it("updates the device's last sync time", async () => {
		const { device: kiosk } = await pairTestDevice(b.org.owner, [b.assignedGroup.id]);
		await buildRoster(kiosk);
		const [row] = await db.select().from(device).where(eq(device.id, kiosk.id));
		expect(row?.lastSyncAt).toBeInstanceOf(Date);
	});
});
