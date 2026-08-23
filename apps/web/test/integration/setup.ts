import { sql } from "drizzle-orm";
import { afterAll, beforeAll, vi } from "vitest";

vi.mock("@/env.server", () => ({
	ENV: {
		NODE_ENV: "test",
		DATABASE_URL: process.env.DATABASE_URL,
		BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
		BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
		DEVICE_SIGNING_KEY: process.env.DEVICE_SIGNING_KEY,
		EMAIL_FROM: "AttendAI <no-reply@attendai.local>",
	},
}));

vi.mock("next/headers", () => ({
	headers: () => {
		throw new Error("next/headers is not available in integration tests; pass a MemberContext instead.");
	},
}));

beforeAll(async () => {
	const { db } = await import("@/services");
	const tables = await db.execute<{ tablename: string }>(
		sql`select tablename from pg_tables where schemaname = 'public'`,
	);
	const names = tables.rows.map((row) => `"public"."${row.tablename}"`).join(", ");
	if (names) await db.execute(sql.raw(`truncate table ${names} restart identity cascade`));
});

afterAll(async () => {
	const { db } = await import("@/services");
	await db.$client.end();
});
