import type { RosterPayload } from "@attendai/shared/contracts/device";
import { beforeAll, describe, expect, it } from "vitest";

import { verifySecret } from "@/server/crypto";
import {
	buildRoster,
	getKioskAccess,
	hasKioskPassphrase,
	setKioskPassphrase,
	setKioskStaffCode,
} from "@/server/services/devices";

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

describe("kiosk IDs", () => {
	it("are assigned with the first passphrase, can be changed and must be unique", async () => {
		const tutor = await setKioskPassphrase(a.org.tutor, "tutor has own words");
		expect(tutor?.staffCode).toMatch(/^\d{6}$/);
		expect((await getKioskAccess(a.org.tutor)).staffCode).toBe(tutor?.staffCode);
		await setKioskStaffCode(a.org.tutor, " tess01 ");
		expect((await getKioskAccess(a.org.tutor)).staffCode).toBe("TESS01");
		await expectCode(setKioskStaffCode(a.org.owner, "TESS01"), "conflict");
		await expectCode(setKioskStaffCode(a.org.tutor, "a b"), "bad_request");
		const again = await setKioskPassphrase(a.org.tutor, "tutor changed words");
		expect(again?.staffCode).toBe("TESS01");
	});

	it("reach devices with each staff member", async () => {
		const { device: kiosk } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const { payload } = decodeJws<RosterPayload>((await buildRoster(kiosk)).jws);
		expect(payload.staff.find((s) => s.memberId === a.org.tutor.memberId)?.staffCode).toBe("TESS01");
	});
});
