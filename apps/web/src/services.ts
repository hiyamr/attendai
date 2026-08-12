import { createAuth } from "@attendai/auth";
import { createDb } from "@attendai/db";
import { member, organizationSettings, userPreference } from "@attendai/db/schema";
import { asc, eq } from "drizzle-orm";

import { ENV } from "./env.server";
import { createMailer } from "./server/email";

export const db = createDb(ENV);
export const sendEmail = createMailer(ENV, db);

export const auth = createAuth(ENV, db, {
	sendEmail,
	resolveActiveOrganization: async (userId) => {
		const [first] = await db
			.select({ organizationId: member.organizationId })
			.from(member)
			.where(eq(member.userId, userId))
			.orderBy(asc(member.createdAt))
			.limit(1);
		return first?.organizationId ?? null;
	},
	onOrganizationCreated: async (organizationId, userId) => {
		await db.insert(organizationSettings).values({ organizationId }).onConflictDoNothing();
		await db.insert(userPreference).values({ userId }).onConflictDoNothing();
	},
});
