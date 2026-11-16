import { createServer, type Server } from "node:net";

import { organizationMailSettings } from "@attendai/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ENV } from "@/env.server";
import { decryptMailSecret, isPrivateAddress } from "@/server/email";
import {
	getMailSettings,
	type MailSettingsInput,
	sendTestEmail,
	setMailEnabled,
	updateMailSettings,
} from "@/server/services/mail-settings";
import { db, sendEmail } from "@/services";

import { createOrganisation, expectCode, type TestOrg } from "./helpers";

/** Just enough SMTP to accept one message per connection, without TLS. */
function fakeSmtp(received: { from: string; to: string[]; data: string }[]) {
	return createServer((socket) => {
		let reading = false;
		let current = { from: "", to: [] as string[], data: "" };
		let buffer = "";
		socket.write("220 fake ESMTP\r\n");
		socket.on("data", (chunk) => {
			buffer += chunk.toString();
			let index = buffer.indexOf("\r\n");
			while (index !== -1) {
				const line = buffer.slice(0, index);
				buffer = buffer.slice(index + 2);
				if (reading) {
					if (line === ".") {
						reading = false;
						received.push(current);
						current = { from: "", to: [], data: "" };
						socket.write("250 queued\r\n");
					} else current.data += `${line}\n`;
				} else if (/^(EHLO|HELO)/i.test(line)) socket.write("250 fake\r\n");
				else if (/^MAIL FROM:/i.test(line)) {
					current.from = line.slice(10);
					socket.write("250 ok\r\n");
				} else if (/^RCPT TO:/i.test(line)) {
					current.to.push(line.slice(8));
					socket.write("250 ok\r\n");
				} else if (/^DATA/i.test(line)) {
					reading = true;
					socket.write("354 go ahead\r\n");
				} else if (/^QUIT/i.test(line)) {
					socket.end("221 bye\r\n");
				} else socket.write("250 ok\r\n");
				index = buffer.indexOf("\r\n");
			}
		});
	});
}

let org: TestOrg;
let server: Server;
let port = 0;
const received: { from: string; to: string[]; data: string }[] = [];

function settings(overrides: Partial<MailSettingsInput> = {}): MailSettingsInput {
	return {
		enabled: true,
		host: "127.0.0.1",
		port,
		security: "none",
		username: null,
		fromName: "Lima Office",
		fromAddress: "attendance@lima.example",
		replyTo: "office@lima.example",
		...overrides,
	};
}

beforeAll(async () => {
	org = await createOrganisation("Lima");
	server = fakeSmtp(received);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	port = typeof address === "object" && address ? address.port : 0;
});

afterAll(() => {
	server.close();
});

describe("organisation mail settings", () => {
	it("are only for owners and admins", async () => {
		await expectCode(getMailSettings(org.tutor), "forbidden");
		await expectCode(updateMailSettings(org.tutor, settings()), "forbidden");
	});

	it("keep the password encrypted and never return it", async () => {
		await updateMailSettings(org.admin, settings({ username: "mailer", password: "s3cret-app-password" }));
		const view = await getMailSettings(org.admin);
		expect(view).toMatchObject({ configured: true, hasPassword: true, username: "mailer" });
		expect(JSON.stringify(view)).not.toContain("s3cret");
		const [row] = await db
			.select()
			.from(organizationMailSettings)
			.where(eq(organizationMailSettings.organizationId, org.organizationId));
		expect(row?.passwordCiphertext).not.toContain("s3cret");
		expect(
			decryptMailSecret(
				ENV.BETTER_AUTH_SECRET,
				org.organizationId,
				row?.passwordNonce ?? "",
				row?.passwordCiphertext ?? "",
			),
		).toBe("s3cret-app-password");
		// Bound to the organisation: it can't be decrypted as someone else's.
		expect(() =>
			decryptMailSecret(
				ENV.BETTER_AUTH_SECRET,
				"another-org",
				row?.passwordNonce ?? "",
				row?.passwordCiphertext ?? "",
			),
		).toThrow();

		await updateMailSettings(org.admin, settings({ username: "mailer" }));
		expect((await getMailSettings(org.admin)).hasPassword).toBe(true);
		await updateMailSettings(org.admin, settings({ username: "mailer", password: null }));
		expect((await getMailSettings(org.admin)).hasPassword).toBe(false);
	});

	it("send a test email and the organisation's own emails through its server", async () => {
		await updateMailSettings(org.admin, settings());
		const before = received.length;
		const result = await sendTestEmail(org.admin);
		expect(result).toMatchObject({ ok: true, error: null });
		expect(received[before]?.to.join()).toContain(org.admin.userEmail);
		expect(received[before]?.from).toContain("attendance@lima.example");
		expect(received[before]?.data).toContain("Reply-To: office@lima.example");

		await sendEmail({
			to: "student@example.test",
			subject: "Consent",
			text: "Hello",
			html: "<p>Hello</p>",
			category: "consent_request",
			organizationId: org.organizationId,
		});
		expect(received.at(-1)?.to.join()).toContain("student@example.test");
		expect(received.at(-1)?.data).toContain("From: Lima Office <attendance@lima.example>");
	});

	it("record why a test failed", async () => {
		await updateMailSettings(org.admin, settings({ port: 1 }));
		const result = await sendTestEmail(org.admin);
		expect(result.ok).toBe(false);
		expect(result.error).toBeTruthy();
		expect((await getMailSettings(org.admin)).lastTestError).toBe(result.error);
	});

	it("aren't used while switched off", async () => {
		await setMailEnabled(org.admin, false);
		// Saving the details afterwards leaves the switch where it is.
		await updateMailSettings(org.admin, { ...settings(), enabled: undefined });
		expect((await getMailSettings(org.admin)).enabled).toBe(false);
		const before = received.length;
		await sendEmail({
			to: "someone@example.test",
			subject: "Hi",
			text: "Hi",
			html: "<p>Hi</p>",
			category: "notification",
			organizationId: org.organizationId,
		});
		expect(received.length).toBe(before);
	});

	it("send the test to another address when asked", async () => {
		await setMailEnabled(org.admin, true);
		const result = await sendTestEmail(org.admin, "it-team@lima.example");
		expect(result).toMatchObject({ ok: true, sentTo: "it-team@lima.example" });
		expect(received.at(-1)?.to.join()).toContain("it-team@lima.example");
		await expectCode(setMailEnabled(org.tutor, false), "forbidden");
	});

	it("can't be switched on before they're saved", async () => {
		const fresh = await createOrganisation("Mike");
		await expectCode(setMailEnabled(fresh.owner, true), "bad_request");
	});

	it("recognise private addresses", () => {
		for (const address of [
			"10.0.0.1",
			"127.0.0.1",
			"192.168.1.5",
			"172.20.0.1",
			"169.254.1.1",
			"::1",
			"fd00::1",
			// Other spellings of loopback and private addresses.
			"0:0:0:0:0:0:0:1",
			"0::1",
			"::ffff:7f00:1",
			"::ffff:a00:1",
			"::ffff:192.168.0.1",
		]) {
			expect(isPrivateAddress(address)).toBe(true);
		}
		for (const address of ["8.8.8.8", "172.32.0.1", "2a00:1450::1"]) {
			expect(isPrivateAddress(address)).toBe(false);
		}
	});
});
