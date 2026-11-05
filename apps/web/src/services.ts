import { createAuth } from "@attendai/auth";
import { createDb } from "@attendai/db";
import { member, organization, organizationSettings, userPreference } from "@attendai/db/schema";
import { isHex, readableOn } from "@attendai/shared/branding";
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
	organizationBrand: async (organizationId) => {
		const [row] = await db
			.select({
				name: organization.name,
				primary: organizationSettings.brandColour,
				theme: organizationSettings.theme,
			})
			.from(organization)
			.leftJoin(organizationSettings, eq(organizationSettings.organizationId, organization.id))
			.where(eq(organization.id, organizationId));
		if (!row) return null;
		const theme = (row.theme ?? {}) as { sidebar?: string | null; appName?: string | null };
		const primary = isHex(row.primary) ? row.primary : null;
		const band = isHex(theme.sidebar) ? theme.sidebar : primary;
		if (!band) return null;
		return { name: theme.appName ?? row.name, band, bandText: readableOn(band), button: primary ?? band };
	},
	onOrganizationCreated: async (organizationId, userId) => {
		await db.insert(organizationSettings).values({ organizationId }).onConflictDoNothing();
		await db.insert(userPreference).values({ userId }).onConflictDoNothing();
	},
});
