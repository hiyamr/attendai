import { createDb } from "@attendai/db";
import { member, organization, organizationSettings, userPreference } from "@attendai/db/schema";
import * as authSchema from "@attendai/db/schema/auth";
import { isHex, readableOn } from "@attendai/shared/branding";
import { PASSWORD_MAX, PASSWORD_MIN } from "@attendai/shared/inputs";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization as organizationPlugin } from "better-auth/plugins/organization";
import { asc, eq } from "drizzle-orm";

import { ENV } from "./env.server";
import { ac, roles } from "./lib/auth-permissions";
import { createMailer, type EmailBrand, emailHtml, escapeHtml } from "./server/email";

// Read through an alias: the build inlines ENV.<public variable>, but tests and staging start one build at other URLs.
const runtime: Pick<typeof ENV, "BETTER_AUTH_URL"> = ENV;

export const db = createDb(ENV);
export const sendEmail = createMailer(ENV, db);

const APP_NAME = "AttendAI";
const SEVEN_DAYS = 60 * 60 * 24 * 7;

/** The organisation's name and colours, so invitation emails carry its branding. */
async function organizationBrand(organizationId: string): Promise<EmailBrand | null> {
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
}

export const auth = betterAuth({
	appName: APP_NAME,
	database: drizzleAdapter(db, { provider: "pg", schema: authSchema }),
	trustedOrigins: [runtime.BETTER_AUTH_URL],
	secret: ENV.BETTER_AUTH_SECRET,
	baseURL: runtime.BETTER_AUTH_URL,
	emailAndPassword: {
		enabled: true,
		minPasswordLength: PASSWORD_MIN,
		maxPasswordLength: PASSWORD_MAX,
		revokeSessionsOnPasswordReset: true,
		resetPasswordTokenExpiresIn: 60 * 30,
		sendResetPassword: async ({ user, url }) => {
			await sendEmail({
				to: user.email,
				subject: `Reset your ${APP_NAME} password`,
				category: "password_reset",
				text: `Hello ${user.name},\n\nUse the link below to choose a new password. It expires in 30 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
				html: emailHtml(
					`Hello ${escapeHtml(user.name)},`,
					"Use the button below to choose a new password. The link expires in 30 minutes.",
					"Choose a new password",
					url,
					"If you did not ask for this, you can ignore this email.",
				),
			});
		},
	},
	session: {
		expiresIn: SEVEN_DAYS,
		updateAge: 60 * 60 * 24,
	},
	user: {
		changeEmail: { enabled: false },
		deleteUser: { enabled: false },
	},
	rateLimit: {
		enabled: true,
		storage: "database",
		window: 60,
		max: 100,
		customRules: {
			"/sign-in/email": { window: 60, max: 8 },
			"/sign-up/email": { window: 60, max: 5 },
			"/request-password-reset": { window: 300, max: 5 },
			"/change-password": { window: 300, max: 5 },
		},
	},
	databaseHooks: {
		session: {
			create: {
				before: async (session) => {
					const [first] = await db
						.select({ organizationId: member.organizationId })
						.from(member)
						.where(eq(member.userId, session.userId))
						.orderBy(asc(member.createdAt))
						.limit(1);
					return { data: { ...session, activeOrganizationId: first?.organizationId ?? null } };
				},
			},
		},
	},
	plugins: [
		organizationPlugin({
			ac,
			roles,
			creatorRole: "owner",
			allowUserToCreateOrganization: true,
			organizationLimit: 10,
			membershipLimit: 200,
			invitationExpiresIn: SEVEN_DAYS,
			cancelPendingInvitationsOnReInvite: true,
			sendInvitationEmail: async ({ email, organization: org, inviter, invitation, role }) => {
				const url = `${runtime.BETTER_AUTH_URL}/invitations/${invitation.id}`;
				const brand = await organizationBrand(org.id).catch(() => null);
				await sendEmail({
					to: email,
					subject: `${inviter.user.name} invited you to ${org.name} on ${APP_NAME}`,
					category: "invitation",
					organizationId: org.id,
					text: `${inviter.user.name} has invited you to join ${org.name} as ${role === "admin" ? "an administrator" : `a ${role}`}.\n\nAccept the invitation: ${url}\n\nThe invitation expires in 7 days.`,
					html: emailHtml(
						"You have been invited",
						`${escapeHtml(inviter.user.name)} has invited you to join ${escapeHtml(org.name)} on ${APP_NAME}.`,
						"View invitation",
						url,
						"The invitation expires in 7 days.",
						brand,
					),
				});
			},
			organizationHooks: {
				afterCreateOrganization: async ({ organization: org, user }) => {
					await db.insert(organizationSettings).values({ organizationId: org.id }).onConflictDoNothing();
					await db.insert(userPreference).values({ userId: user.id }).onConflictDoNothing();
				},
			},
		}),
		nextCookies(),
	],
});
