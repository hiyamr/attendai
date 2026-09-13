import type { z } from "zod";

export type RawSearchParams = Record<string, string | string[] | undefined>;

/** Flattens Next's search params to their first non-empty value. */
export function firstParams(raw: RawSearchParams): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(raw)) {
		const first = Array.isArray(value) ? value[0] : value;
		if (first) out[key] = first;
	}
	return out;
}

/** Parses search params, dropping any field that fails validation instead of failing the whole page. */
export function parseLoose<S extends z.ZodType>(schema: S, raw: Record<string, string>): z.output<S> {
	const result = schema.safeParse(raw);
	if (result.success) return result.data;
	const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
	const cleaned = Object.fromEntries(Object.entries(raw).filter(([key]) => !bad.has(key)));
	return schema.parse(cleaned);
}

export function withQuery(path: string, params: Record<string, string | number | null | undefined>): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
	}
	const qs = query.toString();
	return qs ? `${path}?${qs}` : path;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isLocalDate(value: string | undefined): value is string {
	return Boolean(value && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
}

/** Adds whole days to a YYYY-MM-DD string. */
export function addDays(date: string, days: number): string {
	const [y, m, d] = date.split("-").map(Number);
	const value = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, (d ?? 1) + days));
	return value.toISOString().slice(0, 10);
}
