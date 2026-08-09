import { describe, expect, it } from "vitest";

import { csvRecords, parseCsv, toCsv } from "../src/csv";
import { can } from "../src/permissions";
import { validatePin } from "../src/pin";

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
