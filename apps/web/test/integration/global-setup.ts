import { fileURLToPath } from "node:url";

import { createDb } from "@attendai/db";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const migrationsFolder = fileURLToPath(new URL("../../../../packages/db/src/migrations", import.meta.url));

export default async function setup() {
	const url = new URL(
		process.env.TEST_DATABASE_URL ?? "postgres://postgres:password@localhost:5432/attendai_test",
	);
	const name = url.pathname.slice(1);
	if (!/^[a-z0-9_]+_test$/.test(name)) {
		throw new Error("Integration tests only run against a database whose name ends in _test.");
	}

	const adminUrl = new URL(url);
	adminUrl.pathname = "/postgres";
	const admin = createDb({ DATABASE_URL: adminUrl.toString() });
	try {
		const existing = await admin.$client.query("select 1 from pg_database where datname = $1", [name]);
		if (existing.rowCount === 0) await admin.execute(sql.raw(`create database "${name}"`));
	} finally {
		await admin.$client.end();
	}

	const db = createDb({ DATABASE_URL: url.toString() });
	try {
		await migrate(db, { migrationsFolder });
	} finally {
		await db.$client.end();
	}
}
