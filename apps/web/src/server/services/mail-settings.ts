import { organization, organizationMailSettings } from "@attendai/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { ENV } from "@/env.server";
import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import {
	assertPublicMailHost,
	emailDelivery,
	encryptMailSecret,
	organisationFrom,
	organisationTransport,
} from "../email";
import { badRequest } from "../http";

/** The organisation's own SMTP server. The password is write-only: it never comes back out. */

const hostname = z
	.string()
	.trim()
	.min(1, "Enter the mail server address.")
	.max(253)
	.regex(/^[A-Za-z0-9.-]+$|^\[?[0-9A-Fa-f:.]+\]?$/, "Enter a host name such as smtp.example.com.");

export const mailSettingsSchema = z.object({
	/** Leave out to keep it as it is. The switch on the page sets it on its own with setMailEnabled. */
	enabled: z.boolean().optional(),
	host: hostname,
	port: z.number().int().min(1).max(65535),
	security: z.enum(["starttls", "tls", "none"]),
	username: z.string().trim().max(254).nullable(),
	/** Leave out to keep the saved password, null to remove it. */
	password: z.string().max(512).nullable().optional(),
	fromName: z.string().trim().max(80).nullable(),
	fromAddress: z.email("Enter the address emails come from."),
	replyTo: z.union([z.email("Enter a valid reply-to address."), z.literal("")]).nullable(),
});
export type MailSettingsInput = z.infer<typeof mailSettingsSchema>;

export type MailSettingsView = {
	configured: boolean;
	enabled: boolean;
	host: string;
	port: number;
	security: "starttls" | "tls" | "none";
	username: string | null;
	hasPassword: boolean;
	fromName: string | null;
	fromAddress: string;
	replyTo: string | null;
	lastTestAt: Date | null;
	lastTestError: string | null;
	/** Where emails go when the organisation's own server is off. */
	fallback: ReturnType<typeof emailDelivery>;
};

const PRODUCTION_PORTS = new Set([25, 465, 587, 2525]);

export async function getMailSettings(ctx: MemberContext): Promise<MailSettingsView> {
	assertCan(ctx, "settings.manage");
	const [row] = await db
		.select()
		.from(organizationMailSettings)
		.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
	const fallback = emailDelivery(ENV);
	if (!row) {
		const [org] = await db
			.select({ name: organization.name })
			.from(organization)
			.where(eq(organization.id, ctx.organizationId));
		return {
			configured: false,
			enabled: false,
			host: "",
			port: 587,
			security: "starttls",
			username: null,
			hasPassword: false,
			fromName: org?.name ?? null,
			fromAddress: "",
			replyTo: null,
			lastTestAt: null,
			lastTestError: null,
			fallback,
		};
	}
	return {
		configured: true,
		enabled: row.enabled,
		host: row.host,
		port: row.port,
		security: row.security,
		username: row.username,
		hasPassword: Boolean(row.passwordCiphertext),
		fromName: row.fromName,
		fromAddress: row.fromAddress,
		replyTo: row.replyTo,
		lastTestAt: row.lastTestAt,
		lastTestError: row.lastTestError,
		fallback,
	};
}

function errorText(caught: unknown) {
	const message = caught instanceof Error ? caught.message : String(caught);
	// Keep it short and never echo anything that might contain the password.
	return message.replace(/\s+/g, " ").slice(0, 300);
}

export async function updateMailSettings(ctx: MemberContext, input: MailSettingsInput) {
	assertCan(ctx, "settings.manage");
	if (ENV.NODE_ENV === "production" && !PRODUCTION_PORTS.has(input.port)) {
		throw badRequest("Use one of the standard mail ports: 25, 465, 587 or 2525.");
	}
	try {
		await assertPublicMailHost(ENV, input.host);
	} catch (caught) {
		throw badRequest(errorText(caught));
	}
	const [existing] = await db
		.select()
		.from(organizationMailSettings)
		.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
	let secret: { passwordNonce: string | null; passwordCiphertext: string | null } = {
		passwordNonce: existing?.passwordNonce ?? null,
		passwordCiphertext: existing?.passwordCiphertext ?? null,
	};
	if (input.password === null || !input.username) {
		secret = { passwordNonce: null, passwordCiphertext: null };
	} else if (input.password) {
		const sealed = encryptMailSecret(ENV.BETTER_AUTH_SECRET, ctx.organizationId, input.password);
		secret = { passwordNonce: sealed.nonce, passwordCiphertext: sealed.ciphertext };
	}
	const values = {
		enabled: input.enabled ?? existing?.enabled ?? false,
		host: input.host,
		port: input.port,
		security: input.security,
		username: input.username || null,
		...secret,
		fromName: input.fromName || null,
		fromAddress: input.fromAddress,
		replyTo: input.replyTo || null,
		updatedBy: ctx.userId,
		updatedAt: new Date(),
	};
	await db.transaction(async (tx) => {
		await tx
			.insert(organizationMailSettings)
			.values({ organizationId: ctx.organizationId, ...values })
			.onConflictDoUpdate({ target: organizationMailSettings.organizationId, set: values });
		await audit(tx, ctx, {
			action: "mail_settings.updated",
			entityType: "organisation",
			entityId: ctx.organizationId,
			metadata: { host: input.host, passwordChanged: input.password !== undefined },
		});
	});
}

/** Sends a test email to the person asking, through the saved settings, and records the result. */
/** Starts or stops sending the organisation's emails through its saved server. */
export async function setMailEnabled(ctx: MemberContext, enabled: boolean) {
	assertCan(ctx, "settings.manage");
	const [row] = await db
		.select({ enabled: organizationMailSettings.enabled })
		.from(organizationMailSettings)
		.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
	if (!row) throw badRequest("Save your mail server details first.");
	if (row.enabled === enabled) return;
	await db.transaction(async (tx) => {
		await tx
			.update(organizationMailSettings)
			.set({ enabled, updatedBy: ctx.userId, updatedAt: new Date() })
			.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
		await audit(tx, ctx, {
			action: enabled ? "mail_settings.enabled" : "mail_settings.disabled",
			entityType: "organisation",
			entityId: ctx.organizationId,
		});
	});
}

export const testEmailSchema = z.object({ to: z.email("Enter the address to send the test to.").optional() });

/** Sends a test email through the saved settings, to the given address or the person asking. */
export async function sendTestEmail(ctx: MemberContext, to: string = ctx.userEmail) {
	assertCan(ctx, "settings.manage");
	const [server] = await db
		.select()
		.from(organizationMailSettings)
		.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
	if (!server) throw badRequest("Save your mail server settings first.");
	let error: string | null = null;
	try {
		await assertPublicMailHost(ENV, server.host);
		const transport = organisationTransport(ENV, server);
		try {
			await transport.sendMail({
				from: organisationFrom(server),
				replyTo: server.replyTo ?? undefined,
				to,
				subject: "AttendAI test email",
				text: "This is a test email from your organisation's mail settings in AttendAI. If you can read this, invitations, consent links and notifications will be sent this way.",
				html: "<p>This is a test email from your organisation's mail settings in AttendAI.</p><p>If you can read this, invitations, consent links and notifications will be sent this way.</p>",
			});
		} finally {
			transport.close();
		}
	} catch (caught) {
		error = errorText(caught);
	}
	await db
		.update(organizationMailSettings)
		.set({ lastTestAt: new Date(), lastTestError: error })
		.where(eq(organizationMailSettings.organizationId, ctx.organizationId));
	await audit(db, ctx, {
		action: "mail_settings.tested",
		entityType: "organisation",
		entityId: ctx.organizationId,
		metadata: { ok: error === null },
	});
	return { ok: error === null, error, sentTo: to };
}

/** How this organisation's emails are delivered right now. */
export async function deliveryFor(organizationId: string): Promise<ReturnType<typeof emailDelivery>> {
	const [row] = await db
		.select({ enabled: organizationMailSettings.enabled })
		.from(organizationMailSettings)
		.where(eq(organizationMailSettings.organizationId, organizationId));
	return row?.enabled ? "organisation" : emailDelivery(ENV);
}
