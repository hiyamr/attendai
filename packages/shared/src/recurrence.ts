import { TZDate } from "@date-fns/tz";

export type WeeklyRule = {
	/** ISO weekdays: 1 = Monday … 7 = Sunday. */
	weekdays: number[];
	/** Local wall-clock start time, `HH:mm`. */
	startTime: string;
	durationMinutes: number;
	timezone: string;
	/** Inclusive local start date, `YYYY-MM-DD`. */
	startDate: string;
	/** Inclusive local end date, `YYYY-MM-DD`, or null for no end. */
	endDate: string | null;
};

export type Occurrence = {
	/** Local calendar date of the occurrence, `YYYY-MM-DD`; unique per rule. */
	occurrenceDate: string;
	startsAt: Date;
	endsAt: Date;
};

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseLocalDate(value: string): { year: number; month: number; day: number } {
	const match = DATE_PATTERN.exec(value);
	if (!match) throw new Error(`Invalid date: ${value}`);
	return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function parseLocalTime(value: string): { hours: number; minutes: number } {
	const match = TIME_PATTERN.exec(value);
	if (!match) throw new Error(`Invalid time: ${value}`);
	return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function isValidTimeZone(timezone: string): boolean {
	try {
		new Intl.DateTimeFormat("en-GB", { timeZone: timezone });
		return true;
	} catch {
		return false;
	}
}

/** Converts a wall-clock time in a time zone to an instant. Times inside a DST gap move forward. */
export function zonedInstant(date: string, time: string, timezone: string): Date {
	const { year, month, day } = parseLocalDate(date);
	const { hours, minutes } = parseLocalTime(time);
	const zoned = new TZDate(year, month - 1, day, hours, minutes, 0, timezone);
	return new Date(zoned.getTime());
}

export function localDateOf(instant: Date, timezone: string): string {
	const zoned = new TZDate(instant.getTime(), timezone);
	const y = zoned.getFullYear();
	const m = String(zoned.getMonth() + 1).padStart(2, "0");
	const d = String(zoned.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function localTimeOf(instant: Date, timezone: string): string {
	const zoned = new TZDate(instant.getTime(), timezone);
	return `${String(zoned.getHours()).padStart(2, "0")}:${String(zoned.getMinutes()).padStart(2, "0")}`;
}

function addDays(date: string, days: number): string {
	const { year, month, day } = parseLocalDate(date);
	const utc = new Date(Date.UTC(year, month - 1, day + days));
	return utc.toISOString().slice(0, 10);
}

function isoWeekday(date: string): number {
	const { year, month, day } = parseLocalDate(date);
	const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
	return weekday === 0 ? 7 : weekday;
}

/**
 * Expands a weekly rule into concrete occurrences whose start falls in [from, to).
 * Each occurrence keeps its local wall-clock time, so it stays at the same local hour across DST changes.
 */
export function expandWeeklyRule(rule: WeeklyRule, from: Date, to: Date): Occurrence[] {
	if (rule.weekdays.length === 0 || rule.durationMinutes <= 0) return [];
	const weekdays = new Set(rule.weekdays);
	const firstCandidate = localDateOf(from, rule.timezone);
	let cursor = firstCandidate < rule.startDate ? rule.startDate : addDays(firstCandidate, -1);
	const lastLocal = localDateOf(to, rule.timezone);
	const occurrences: Occurrence[] = [];

	while (cursor <= lastLocal) {
		if (rule.endDate && cursor > rule.endDate) break;
		if (cursor >= rule.startDate && weekdays.has(isoWeekday(cursor))) {
			const startsAt = zonedInstant(cursor, rule.startTime, rule.timezone);
			if (startsAt.getTime() >= from.getTime() && startsAt.getTime() < to.getTime()) {
				occurrences.push({
					occurrenceDate: cursor,
					startsAt,
					endsAt: new Date(startsAt.getTime() + rule.durationMinutes * 60_000),
				});
			}
		}
		cursor = addDays(cursor, 1);
	}
	return occurrences;
}

export const WEEKDAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function describeWeekdays(weekdays: number[]): string {
	const sorted = [...weekdays].sort((a, b) => a - b);
	if (sorted.length === 7) return "Every day";
	if (sorted.join() === "1,2,3,4,5") return "Weekdays";
	return sorted.map((day) => WEEKDAY_LABELS[day - 1]?.slice(0, 3)).join(", ");
}
