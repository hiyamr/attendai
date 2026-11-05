import { describe, expect, it } from "vitest";

import { csvRecords, parseCsv, toCsv } from "../src/csv";
import { can, canOpenPage } from "../src/permissions";
import { validateKioskPassphrase, validatePin } from "../src/pin";

describe("csv", () => {
	it("round-trips quoted values", () => {
		const csv = toCsv(["name", "note"], [["Ava, Jr", 'said "hi"\nthen left']]);
		expect(parseCsv(csv)).toEqual([
			["name", "note"],
			["Ava, Jr", 'said "hi"\nthen left'],
		]);
	});

	it("neutralises spreadsheet formulas", () => {
		expect(toCsv(["x"], [["=SUM(A1)"]])).toBe("x\r\n'=SUM(A1)");
	});

	it("normalises headers and strips the byte order mark", () => {
		const { headers, records } = csvRecords("﻿Given Name,Family-Name\r\nSam,Rahman\r\n");
		expect(headers).toEqual(["given_name", "family_name"]);
		expect(records).toEqual([{ given_name: "Sam", family_name: "Rahman" }]);
	});
});

describe("validatePin", () => {
	it("accepts reasonable PINs and rejects weak ones", () => {
		expect(validatePin("482915")).toBeNull();
		for (const weak of ["1234", "111111", "123456", "987654", "12a456"]) {
			expect(validatePin(weak)).not.toBeNull();
		}
	});
});

describe("permissions", () => {
	it("limits destructive and administrative actions", () => {
		expect(can("tutor", "attendance.correct")).toBe(true);
		expect(can("tutor", "devices.manage")).toBe(false);
		expect(can("tutor", "devices.elevate.admin")).toBe(false);
		expect(can("admin", "organisation.delete")).toBe(false);
		expect(can("owner", "organisation.delete")).toBe(true);
	});
});

describe("validateKioskPassphrase", () => {
	it("accepts a few words", () => {
		expect(validateKioskPassphrase("blue kettle river")).toBeNull();
	});
	it("rejects short, repeated and obvious passphrases", () => {
		expect(validateKioskPassphrase("short")).toMatch(/at least 8/);
		expect(validateKioskPassphrase("aaaaaaaaaa")).toMatch(/repeating/);
		expect(validateKioskPassphrase("Password")).toMatch(/too easy/);
		expect(validateKioskPassphrase("x".repeat(129) + "y")).toMatch(/128/);
	});
});

describe("canOpenPage", () => {
	it("hides admin pages from tutors and allows their own pages", () => {
		expect(canOpenPage("tutor", "/app/sessions")).toBe(true);
		expect(canOpenPage("tutor", "/app/sessions/abc")).toBe(true);
		expect(canOpenPage("tutor", "/app/sessions/new")).toBe(false);
		expect(canOpenPage("tutor", "/app/students/new")).toBe(false);
		expect(canOpenPage("tutor", "/app/devices")).toBe(false);
		expect(canOpenPage("tutor", "/app/settings/branding")).toBe(false);
		expect(canOpenPage("tutor", "/app/settings/profile")).toBe(true);
		expect(canOpenPage("admin", "/app/settings/branding")).toBe(true);
		expect(canOpenPage("admin", "/app/devices")).toBe(true);
	});
});
