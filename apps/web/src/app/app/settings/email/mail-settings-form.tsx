"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { CircleCheck, CircleX, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { FieldShell } from "@/components/app/form-controls";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { InfoNote, Panel, SaveActions } from "../_components/settings-ui";

type Security = "starttls" | "tls" | "none";

type MailSettings = {
	configured: boolean;
	enabled: boolean;
	host: string;
	port: number;
	security: Security;
	username: string | null;
	hasPassword: boolean;
	fromName: string | null;
	fromAddress: string;
	replyTo: string | null;
	lastTestAt: string | null;
	lastTestError: string | null;
	fallback: "organisation" | "smtp" | "development_mailbox" | "unavailable";
};

type Values = {
	enabled: boolean;
	host: string;
	port: string;
	security: Security;
	username: string;
	password: string;
	clearPassword: boolean;
	fromName: string;
	fromAddress: string;
	replyTo: string;
};

const DEFAULT_PORT: Record<Security, number> = { starttls: 587, tls: 465, none: 25 };

function toValues(s: MailSettings): Values {
	return {
		enabled: s.enabled,
		host: s.host,
		port: String(s.port),
		security: s.security,
		username: s.username ?? "",
		password: "",
		clearPassword: false,
		fromName: s.fromName ?? "",
		fromAddress: s.fromAddress,
		replyTo: s.replyTo ?? "",
	};
}

const FALLBACK: Record<MailSettings["fallback"], string> = {
	organisation: "",
	smtp: "While this is off, emails are sent from AttendAI's shared address.",
	development_mailbox: "While this is off, emails go to the development mailbox at /dev/mail.",
	unavailable: "While this is off, emails can't be sent: no shared mail server is set up for AttendAI.",
};

export function MailSettingsForm({ initial, userEmail }: { initial: MailSettings; userEmail: string }) {
	const router = useRouter();
	const ids = { enabled: useId(), security: useId() };
	const [saved, setSaved] = useState(initial);
	const [values, setValues] = useState(() => toValues(initial));
	const [pending, setPending] = useState(false);
	const [testing, setTesting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Missing fields are only flagged once someone tries to save, not while they're still typing.
	const [attempted, setAttempted] = useState(false);
	const [test, setTest] = useState<{ ok: boolean; error: string | null; at: string } | null>(
		initial.lastTestAt
			? { ok: !initial.lastTestError, error: initial.lastTestError, at: initial.lastTestAt }
			: null,
	);

	const base = toValues(saved);
	const dirty = (Object.keys(values) as (keyof Values)[]).some((key) => values[key] !== base[key]);
	const port = Number(values.port);
	const problems = {
		host: values.host.trim() ? null : "Enter the mail server address.",
		port: Number.isInteger(port) && port >= 1 && port <= 65535 ? null : "Enter a port between 1 and 65535.",
		fromAddress: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.fromAddress.trim())
			? null
			: "Enter the address emails come from.",
		replyTo:
			!values.replyTo.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.replyTo.trim())
				? null
				: "Enter a valid reply-to address.",
	};
	const invalid = Object.values(problems).some(Boolean);
	const set = <K extends keyof Values>(key: K, value: Values[K]) =>
		setValues((v) => ({ ...v, [key]: value }));

	async function save(event: React.FormEvent) {
		event.preventDefault();
		if (!dirty) return;
		if (invalid) {
			setAttempted(true);
			setError(
				`Fill in ${[problems.host && "the SMTP server", problems.port && "a valid port", problems.fromAddress && "the from address", problems.replyTo && "a valid reply-to address"].filter(Boolean).join(", ")} before saving.`,
			);
			return;
		}
		setAttempted(false);
		setPending(true);
		setError(null);
		try {
			const next = await api<MailSettings>("/organisation/mail", {
				method: "PUT",
				json: {
					enabled: values.enabled,
					host: values.host.trim(),
					port,
					security: values.security,
					username: values.username.trim() || null,
					...(values.clearPassword
						? { password: null }
						: values.password
							? { password: values.password }
							: {}),
					fromName: values.fromName.trim() || null,
					fromAddress: values.fromAddress.trim(),
					replyTo: values.replyTo.trim() || null,
				},
			});
			const fresh = { ...next, lastTestAt: next.lastTestAt ? String(next.lastTestAt) : null };
			setSaved(fresh);
			setValues(toValues(fresh));
			toast.success("Email settings saved");
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
		} finally {
			setPending(false);
		}
	}

	async function sendTest() {
		setTesting(true);
		try {
			const result = await api<{ ok: boolean; error: string | null; sentTo: string }>(
				"/organisation/mail/test",
				{
					method: "POST",
				},
			);
			setTest({ ok: result.ok, error: result.error, at: new Date().toISOString() });
			if (result.ok) toast.success(`Test email sent to ${result.sentTo}`);
		} catch (caught) {
			setTest({ ok: false, error: errorMessage(caught), at: new Date().toISOString() });
		} finally {
			setTesting(false);
		}
	}

	return (
		<form id="mail-settings" onSubmit={save} className="space-y-5">
			<Panel
				title="Your mail server"
				description="The SMTP details from your email provider or IT team. Most providers list them under SMTP or outgoing mail."
				footer={
					<SaveActions
						dirty={dirty}
						pending={pending}
						onDiscard={() => setValues(base)}
						form="mail-settings"
					/>
				}
			>
				<div className="grid gap-5">
					<div className="flex items-start gap-3 rounded-md border p-3">
						<Checkbox
							id={ids.enabled}
							checked={values.enabled}
							onCheckedChange={(next) => set("enabled", Boolean(next))}
							className="mt-0.5"
						/>
						<div className="space-y-0.5">
							<Label htmlFor={ids.enabled} className="font-medium">
								Send emails through this server
							</Label>
							<p className="text-muted-foreground text-sm">
								{values.enabled
									? "Invitations, consent links and notifications use this server. Password reset emails still come from AttendAI."
									: FALLBACK[saved.fallback]}
							</p>
						</div>
					</div>

					<div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
						<TextField
							label="SMTP server"
							value={values.host}
							onChange={(e) => set("host", e.target.value)}
							placeholder="smtp.example.com"
							autoComplete="off"
							spellCheck={false}
							error={(attempted || values.host) && problems.host ? problems.host : undefined}
						/>
						<TextField
							label="Port"
							inputMode="numeric"
							value={values.port}
							onChange={(e) => set("port", e.target.value.replace(/\D/g, "").slice(0, 5))}
							error={problems.port ?? undefined}
						/>
					</div>
					<FieldShell
						label="Security"
						htmlFor={ids.security}
						hint="STARTTLS on port 587 is the most common. Only use no encryption on a trusted local network."
					>
						<NativeSelect
							id={ids.security}
							value={values.security}
							className="h-10 w-full max-w-sm"
							onChange={(e) => {
								const security = e.target.value as Security;
								setValues((v) => ({
									...v,
									security,
									// Move the port along with it while it's still one of the defaults.
									port: Object.values(DEFAULT_PORT).includes(Number(v.port))
										? String(DEFAULT_PORT[security])
										: v.port,
								}));
							}}
						>
							<NativeSelectOption value="starttls">STARTTLS (usually port 587)</NativeSelectOption>
							<NativeSelectOption value="tls">SSL/TLS (usually port 465)</NativeSelectOption>
							<NativeSelectOption value="none">No encryption</NativeSelectOption>
						</NativeSelect>
					</FieldShell>

					<div className="grid gap-4 sm:grid-cols-2">
						<TextField
							label="Username"
							value={values.username}
							onChange={(e) => set("username", e.target.value)}
							autoComplete="off"
							spellCheck={false}
							hint="Often your full email address. Leave empty if the server doesn't need a login."
						/>
						<TextField
							label="Password"
							type="password"
							value={values.password}
							disabled={!values.username.trim() || values.clearPassword}
							onChange={(e) => set("password", e.target.value)}
							autoComplete="new-password"
							placeholder={saved.hasPassword && !values.clearPassword ? "Saved. Leave blank to keep it." : ""}
							hint={
								saved.hasPassword ? (
									<button
										type="button"
										className="text-primary underline-offset-4 hover:underline"
										onClick={() =>
											setValues((v) => ({ ...v, clearPassword: !v.clearPassword, password: "" }))
										}
									>
										{values.clearPassword ? "Keep the saved password" : "Remove the saved password"}
									</button>
								) : (
									"Stored encrypted and never shown again. Use an app password if your provider offers one."
								)
							}
						/>
					</div>
				</div>
				{error ? (
					<div className="mt-4">
						<FormAlert>{error}</FormAlert>
					</div>
				) : null}
			</Panel>

			<Panel title="Sender" description="How your emails appear in people's inboxes.">
				<div className="grid gap-4 sm:grid-cols-2">
					<TextField
						label="From name"
						value={values.fromName}
						maxLength={80}
						onChange={(e) => set("fromName", e.target.value)}
						placeholder="Your organisation"
					/>
					<TextField
						label="From address"
						type="email"
						value={values.fromAddress}
						onChange={(e) => set("fromAddress", e.target.value)}
						placeholder="attendance@example.com"
						error={
							(attempted || values.fromAddress) && problems.fromAddress ? problems.fromAddress : undefined
						}
						hint="Your provider has to allow sending from this address."
					/>
					<TextField
						label="Reply-to address (optional)"
						type="email"
						value={values.replyTo}
						onChange={(e) => set("replyTo", e.target.value)}
						placeholder="office@example.com"
						error={problems.replyTo ?? undefined}
						hint="Where replies go, if not the from address."
					/>
				</div>
			</Panel>

			<Panel
				title="Send a test email"
				description={`Sends a short email to ${userEmail} using the saved settings.`}
			>
				<div className="flex flex-wrap items-center gap-3">
					<Button
						type="button"
						variant="outline"
						disabled={!saved.configured || dirty || testing}
						onClick={sendTest}
					>
						{testing ? <Spinner /> : <Send />}
						Send test email
					</Button>
					{dirty ? <span className="text-muted-foreground text-sm">Save your changes first.</span> : null}
					{!saved.configured && !dirty ? (
						<span className="text-muted-foreground text-sm">Save your server details first.</span>
					) : null}
				</div>
				{test ? (
					<p
						className={
							test.ok
								? "text-present mt-3 flex items-start gap-2 text-sm"
								: "text-destructive mt-3 flex items-start gap-2 text-sm"
						}
						role="status"
					>
						{test.ok ? (
							<CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
						) : (
							<CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />
						)}
						<span>
							{test.ok ? "The last test email was sent" : `The last test failed: ${test.error}`}
							<span className="text-muted-foreground">
								{" "}
								({new Date(test.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })})
							</span>
						</span>
					</p>
				) : null}
			</Panel>

			<InfoNote>
				Turning the server on doesn&apos;t send a test by itself. Send one after saving to check the details,
				and check your spam folder if it doesn&apos;t arrive.
			</InfoNote>
		</form>
	);
}
