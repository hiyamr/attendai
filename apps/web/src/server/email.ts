import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import type { AuthEmail } from "@attendai/auth";
import type { Database } from "@attendai/db";
import { devMailbox, organizationMailSettings } from "@attendai/db/schema";
import { eq } from "drizzle-orm";
import { createTransport, type Transporter } from "nodemailer";

export type EmailConfig = {
	NODE_ENV: "development" | "production" | "test";
	SMTP_URL?: string;
	EMAIL_FROM?: string;
	BETTER_AUTH_SECRET?: string;
};

export type EmailDelivery = "organisation" | "smtp" | "development_mailbox" | "unavailable";

export function emailDelivery(config: EmailConfig): EmailDelivery {
	if (config.SMTP_URL) return "smtp";
	if (config.NODE_ENV !== "production") return "development_mailbox";
	return "unavailable";
}

// ---------- Stored SMTP passwords ----------

function secretKey(serverSecret: string) {
	return Buffer.from(hkdfSync("sha256", serverSecret, "attendai", "attendai/organisation-smtp/v1", 32));
}

export function encryptMailSecret(serverSecret: string, organizationId: string, plaintext: string) {
	const nonce = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", secretKey(serverSecret), nonce);
	cipher.setAAD(Buffer.from(`organisation-smtp:${organizationId}`));
	const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
	return { nonce: nonce.toString("base64"), ciphertext: body.toString("base64") };
}

export function decryptMailSecret(
	serverSecret: string,
	organizationId: string,
	nonce: string,
	ciphertext: string,
) {
	const body = Buffer.from(ciphertext, "base64");
	const decipher = createDecipheriv("aes-256-gcm", secretKey(serverSecret), Buffer.from(nonce, "base64"));
	decipher.setAAD(Buffer.from(`organisation-smtp:${organizationId}`));
	decipher.setAuthTag(body.subarray(body.length - 16));
	return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString(
		"utf8",
	);
}

// ---------- Organisation mail servers ----------

export type OrganisationMailServer = typeof organizationMailSettings.$inferSelect;

/** Private and loopback addresses, which an organisation's mail server mustn't point at in production. */
export function isPrivateAddress(address: string): boolean {
	if (isIP(address) === 4) {
		const [a = 0, b = 0] = address.split(".").map(Number);
		return (
			a === 10 ||
			a === 127 ||
			a === 0 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 100 && b >= 64 && b <= 127)
		);
	}
	if (isIP(address) === 6) {
		const lower = address.toLowerCase();
		if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
		return (
			lower === "::1" ||
			lower === "::" ||
			lower.startsWith("fc") ||
			lower.startsWith("fd") ||
			lower.startsWith("fe80")
		);
	}
	return false;
}

/**
 * In production an organisation's mail server must be on the public internet, so the setting
 * can't be used to reach services inside the network AttendAI runs in.
 */
export async function assertPublicMailHost(config: EmailConfig, host: string) {
	if (config.NODE_ENV !== "production") return;
	const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
	if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
		throw new Error("That mail server address points inside a private network.");
	}
}

export function organisationTransport(config: EmailConfig, server: OrganisationMailServer): Transporter {
	const password =
		server.passwordNonce && server.passwordCiphertext && config.BETTER_AUTH_SECRET
			? decryptMailSecret(
					config.BETTER_AUTH_SECRET,
					server.organizationId,
					server.passwordNonce,
					server.passwordCiphertext,
				)
			: undefined;
	return createTransport({
		host: server.host,
		port: server.port,
		secure: server.security === "tls",
		requireTLS: server.security === "starttls",
		ignoreTLS: server.security === "none",
		auth: server.username ? { user: server.username, pass: password ?? "" } : undefined,
		tls: { minVersion: "TLSv1.2" },
		connectionTimeout: 10_000,
		greetingTimeout: 10_000,
		socketTimeout: 20_000,
	});
}

export function organisationFrom(server: OrganisationMailServer) {
	const name = server.fromName?.replace(/["\r\n]/g, "").trim();
	return name ? `"${name}" <${server.fromAddress}>` : server.fromAddress;
}

export function createMailer(config: EmailConfig, database: Database) {
	let transport: Transporter | null = null;
	const organisationTransports = new Map<string, { stamp: number; transport: Transporter }>();
	const from = config.EMAIL_FROM || "AttendAI <no-reply@attendai.local>";

	async function organisationServer(organizationId: string) {
		const [server] = await database
			.select()
			.from(organizationMailSettings)
			.where(eq(organizationMailSettings.organizationId, organizationId));
		return server?.enabled ? server : null;
	}

	return async function sendEmail(email: AuthEmail): Promise<void> {
		const server = email.organizationId ? await organisationServer(email.organizationId) : null;
		if (server) {
			await assertPublicMailHost(config, server.host);
			const stamp = server.updatedAt.getTime();
			let cached = organisationTransports.get(server.organizationId);
			if (!cached || cached.stamp !== stamp) {
				cached = { stamp, transport: organisationTransport(config, server) };
				organisationTransports.set(server.organizationId, cached);
			}
			await cached.transport.sendMail({
				from: organisationFrom(server),
				replyTo: server.replyTo ?? undefined,
				to: email.to,
				subject: email.subject,
				text: email.text,
				html: email.html,
			});
			return;
		}
		const delivery = emailDelivery(config);
		if (delivery === "smtp" && config.SMTP_URL) {
			transport ??= createTransport(config.SMTP_URL);
			await transport.sendMail({
				from,
				to: email.to,
				subject: email.subject,
				text: email.text,
				html: email.html,
			});
			return;
		}
		if (delivery === "development_mailbox") {
			await database.insert(devMailbox).values({
				to: email.to,
				subject: email.subject,
				category: email.category,
				text: email.text,
				html: email.html,
			});
			return;
		}
		console.warn(`Email delivery is not configured; a ${email.category} email was not sent.`);
	};
}
