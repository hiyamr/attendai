import type { AuthEmail } from "@attendai/auth";
import type { Database } from "@attendai/db";
import { devMailbox } from "@attendai/db/schema";
import { createTransport, type Transporter } from "nodemailer";

export type EmailConfig = {
	NODE_ENV: "development" | "production" | "test";
	SMTP_URL?: string;
	EMAIL_FROM?: string;
};

export type EmailDelivery = "smtp" | "development_mailbox" | "unavailable";

export function emailDelivery(config: EmailConfig): EmailDelivery {
	if (config.SMTP_URL) return "smtp";
	if (config.NODE_ENV !== "production") return "development_mailbox";
	return "unavailable";
}

export function createMailer(config: EmailConfig, database: Database) {
	let transport: Transporter | null = null;
	const from = config.EMAIL_FROM || "AttendAI <no-reply@attendai.local>";

	return async function sendEmail(email: AuthEmail): Promise<void> {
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
