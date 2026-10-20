/**
 * Grants or removes the AttendAI service admin role. Run on the server only:
 *   pnpm admin grant you@example.com
 *   pnpm admin revoke you@example.com
 *   pnpm admin list
 */
import { platformAdmin, platformAuditLog, user } from "@attendai/db/schema";
import { eq } from "drizzle-orm";

import { db } from "../src/services";

const [command, email] = process.argv.slice(2);
const operator = process.env.USERNAME ?? process.env.USER ?? "server operator";

async function findUser(address: string | undefined) {
	if (!address) throw new Error("Give the person's email address.");
	const [row] = await db.select().from(user).where(eq(user.email, address.toLowerCase()));
	if (!row) throw new Error(`No account uses ${address}. They need to sign up first.`);
	return row;
}

async function main() {
	if (command === "grant") {
		const target = await findUser(email);
		await db
			.insert(platformAdmin)
			.values({ userId: target.id, grantedBy: `command line (${operator})` })
			.onConflictDoNothing();
		await db.insert(platformAuditLog).values({
			actorName: `command line (${operator})`,
			action: "admin.granted",
			targetType: "user",
			targetId: target.id,
		});
		console.log(`${target.email} is now a service admin. They open the console at /admin.`);
	} else if (command === "revoke") {
		const target = await findUser(email);
		await db.delete(platformAdmin).where(eq(platformAdmin.userId, target.id));
		await db.insert(platformAuditLog).values({
			actorName: `command line (${operator})`,
			action: "admin.revoked",
			targetType: "user",
			targetId: target.id,
		});
		console.log(`${target.email} is no longer a service admin.`);
	} else if (command === "list") {
		const rows = await db
			.select({ email: user.email, name: user.name, grantedAt: platformAdmin.grantedAt })
			.from(platformAdmin)
			.innerJoin(user, eq(user.id, platformAdmin.userId));
		if (rows.length === 0) console.log("No service admins yet.");
		for (const r of rows)
			console.log(`${r.email}  ${r.name}  since ${r.grantedAt.toISOString().slice(0, 10)}`);
	} else {
		console.log("Usage: pnpm admin grant <email> | revoke <email> | list");
		process.exitCode = 1;
	}
}

main()
	.catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(() => process.exit());
