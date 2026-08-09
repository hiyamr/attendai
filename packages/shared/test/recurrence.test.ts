import { describe, expect, it } from "vitest";

import { expandWeeklyRule, localDateOf, localTimeOf, zonedInstant } from "../src/recurrence";

const london = "Europe/London";

describe("zonedInstant", () => {
	it("converts British winter and summer times correctly", () => {
		expect(zonedInstant("2026-01-15", "16:00", london).toISOString()).toBe("2026-01-15T16:00:00.000Z");
		expect(zonedInstant("2026-07-15", "16:00", london).toISOString()).toBe("2026-07-15T15:00:00.000Z");
	});

	it("moves times inside the spring-forward gap to a valid instant", () => {
		const instant = zonedInstant("2026-03-29", "01:30", london);
		expect(localTimeOf(instant, london)).toBe("02:30");
	});
});

describe("expandWeeklyRule", () => {
	const rule = {
		weekdays: [1, 3],
		startTime: "16:00",
		durationMinutes: 60,
		timezone: london,
		startDate: "2026-03-16",
		endDate: null,
	};

	it("keeps the same local time across the spring clock change", () => {
		const occurrences = expandWeeklyRule(
			rule,
			new Date("2026-03-20T00:00:00Z"),
			new Date("2026-04-05T00:00:00Z"),
		);
		expect(occurrences.map((o) => o.occurrenceDate)).toEqual([
			"2026-03-23",
			"2026-03-25",
			"2026-03-30",
			"2026-04-01",
		]);
		for (const occurrence of occurrences) expect(localTimeOf(occurrence.startsAt, london)).toBe("16:00");
		expect(occurrences[0]?.startsAt.toISOString()).toBe("2026-03-23T16:00:00.000Z");
		expect(occurrences[2]?.startsAt.toISOString()).toBe("2026-03-30T15:00:00.000Z");
	});

	it("keeps the same local time and duration across the autumn clock change", () => {
		const occurrences = expandWeeklyRule(
			{ ...rule, weekdays: [7], startTime: "01:30" },
			new Date("2026-10-18T00:00:00Z"),
			new Date("2026-11-02T00:00:00Z"),
		);
		expect(occurrences.map((o) => localTimeOf(o.startsAt, london))).toEqual(["01:30", "01:30", "01:30"]);
		expect(occurrences.map((o) => o.endsAt.getTime() - o.startsAt.getTime())).toEqual([
			3600_000, 3600_000, 3600_000,
		]);
	});

	it("respects start and end dates", () => {
		const occurrences = expandWeeklyRule(
			{ ...rule, endDate: "2026-03-23" },
			new Date("2026-03-01T00:00:00Z"),
			new Date("2026-04-30T00:00:00Z"),
		);
		expect(occurrences.map((o) => o.occurrenceDate)).toEqual(["2026-03-16", "2026-03-18", "2026-03-23"]);
	});

	it("handles zones ahead of UTC on local date boundaries", () => {
		const tokyo = {
			...rule,
			timezone: "Asia/Tokyo",
			weekdays: [1],
			startTime: "08:00",
			startDate: "2026-01-01",
		};
		const occurrences = expandWeeklyRule(
			tokyo,
			new Date("2026-01-04T20:00:00Z"),
			new Date("2026-01-06T00:00:00Z"),
		);
		expect(occurrences).toHaveLength(1);
		expect(localDateOf(occurrences[0]?.startsAt ?? new Date(), "Asia/Tokyo")).toBe("2026-01-05");
	});
});
