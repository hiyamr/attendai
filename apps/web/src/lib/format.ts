const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string, options: Intl.DateTimeFormatOptions) {
	const key = `${timezone}|${JSON.stringify(options)}`;
	let value = cache.get(key);
	if (!value) {
		value = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, ...options });
		cache.set(key, value);
	}
	return value;
}

type DateInput = Date | string | number;
const toDate = (value: DateInput) => (value instanceof Date ? value : new Date(value));

export function formatTime(value: DateInput, timezone: string) {
	return formatter(timezone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(toDate(value));
}

export function formatDate(value: DateInput, timezone: string) {
	return formatter(timezone, { day: "numeric", month: "short", year: "numeric" }).format(toDate(value));
}

export function formatDayDate(value: DateInput, timezone: string) {
	return formatter(timezone, { weekday: "short", day: "numeric", month: "short" }).format(toDate(value));
}

export function formatLongDate(value: DateInput, timezone: string) {
	return formatter(timezone, { weekday: "long", day: "numeric", month: "long" }).format(toDate(value));
}

export function formatDateTime(value: DateInput, timezone: string) {
	return formatter(timezone, {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(toDate(value));
}

export function formatTimeRange(start: DateInput, end: DateInput, timezone: string) {
	return `${formatTime(start, timezone)}–${formatTime(end, timezone)}`;
}

export function localDateKey(value: DateInput, timezone: string) {
	const parts = formatter(timezone, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
		toDate(value),
	);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return `${get("year")}-${get("month")}-${get("day")}`;
}

export function relativeTime(value: DateInput, now: Date = new Date()) {
	const diff = toDate(value).getTime() - now.getTime();
	const abs = Math.abs(diff);
	const rtf = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
	if (abs < 45_000) return "just now";
	if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), "minute");
	if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), "hour");
	return rtf.format(Math.round(diff / 86_400_000), "day");
}

export function formatPercent(rate: number | null | undefined, digits = 0) {
	if (rate === null || rate === undefined) return "–";
	return `${(rate * 100).toFixed(digits)}%`;
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`) {
	return `${count.toLocaleString("en-GB")} ${count === 1 ? singular : pluralForm}`;
}
