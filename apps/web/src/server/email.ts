import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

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

export type Email = {
	to: string;
	subject: string;
	text: string;
	html: string;
	category: "password_reset" | "invitation" | "consent_request" | "notification" | "test";
	/** Sent on behalf of this organisation, through its own mail server when it has one. */
	organizationId?: string;
};

export type EmailBrand = { name: string; band: string; bandText: string; button: string };

export function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** The account emails' layout: heading, one paragraph, one button. */
export function emailHtml(
	heading: string,
	body: string,
	action: string,
	url: string,
	footer: string,
	brand: EmailBrand | null = null,
): string {
	const header = brand
		? `<p style="margin:-32px -32px 24px;padding:16px 32px;border-radius:8px 8px 0 0;background:${brand.band};color:${brand.bandText};font-weight:600;letter-spacing:-0.01em">${escapeHtml(brand.name)}</p>`
		: '<p style="margin:0 0 24px;font-weight:600;letter-spacing:-0.01em">AttendAI</p>';
	const button = brand?.button ?? "#1f5c4a";
	return `<!doctype html><html lang="en-GB"><body style="margin:0;padding:32px;background:#f5f4f0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d2321">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e1da;border-radius:8px"><tr><td style="padding:32px">
${header}
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${heading}</h1>
<p style="margin:0 0 24px;line-height:1.55">${body}</p>
<a href="${url}" style="display:inline-block;background:${button};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:500">${action}</a>
<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#5d6460">${footer}</p>
</td></tr></table></body></html>`;
}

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

// Loopback, private, link-local, shared, multicast and reserved ranges. BlockList also matches
// long-form and IPv4-mapped IPv6 spellings such as 0:0:0:0:0:0:0:1 and ::ffff:7f00:1.
const BLOCKED = new BlockList();
for (const [network, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["224.0.0.0", 3],
] as const) {
	BLOCKED.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
	["::", 127],
	["64:ff9b::", 96],
	["fc00::", 7],
	["fe80::", 10],
	["ff00::", 8],
] as const) {
	BLOCKED.addSubnet(network, prefix, "ipv6");
}

/** Addresses an organisation's mail server mustn't point at in production. */
export function isPrivateAddress(address: string): boolean {
	const family = isIP(address);
	return family !== 0 && BLOCKED.check(address, family === 6 ? "ipv6" : "ipv4");
}

/**
 * The address to connect to for an organisation's mail server. In production it must be on the
 * public internet, so the setting can't reach services inside the network AttendAI runs in, and
 * the connection goes to the address that was checked, so a second DNS answer can't change it.
 */
export async function resolveMailHost(config: EmailConfig, host: string): Promise<string> {
	const bare = host.replace(/^\[|\]$/g, "");
	if (config.NODE_ENV !== "production") return bare;
	const addresses = isIP(bare) ? [{ address: bare }] : await lookup(bare, { all: true });
	const first = addresses[0];
	if (!first || addresses.some((a) => isPrivateAddress(a.address))) {
		throw new Error("That mail server address points inside a private network.");
	}
	return first.address;
}

export function organisationTransport(
	config: EmailConfig,
	server: OrganisationMailServer,
	address: string,
): Transporter {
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
		host: address,
		port: server.port,
		secure: server.security === "tls",
		requireTLS: server.security === "starttls",
		ignoreTLS: server.security === "none",
		auth: server.username ? { user: server.username, pass: password ?? "" } : undefined,
		// Certificates are checked against the host name even though we connect by address.
		tls: { minVersion: "TLSv1.2", ...(isIP(address) && !isIP(server.host) && { servername: server.host }) },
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
	const organisationTransports = new Map<string, { stamp: string; transport: Transporter }>();
	const from = config.EMAIL_FROM || "AttendAI <no-reply@attendai.local>";

	async function organisationServer(organizationId: string) {
		const [server] = await database
			.select()
			.from(organizationMailSettings)
			.where(eq(organizationMailSettings.organizationId, organizationId));
		return server?.enabled ? server : null;
	}

	return async function sendEmail(email: Email): Promise<void> {
		const server = email.organizationId ? await organisationServer(email.organizationId) : null;
		if (server) {
			const address = await resolveMailHost(config, server.host);
			const stamp = `${server.updatedAt.getTime()}:${address}`;
			let cached = organisationTransports.get(server.organizationId);
			if (!cached || cached.stamp !== stamp) {
				cached?.transport.close();
				cached = { stamp, transport: organisationTransport(config, server, address) };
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
