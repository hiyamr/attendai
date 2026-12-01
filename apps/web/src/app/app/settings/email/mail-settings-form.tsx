"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Switch } from "@attendai/ui/components/switch";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, CircleCheck, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FieldShell } from "@/components/app/form-controls";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { Panel, SaveActions } from "../_components/settings-ui";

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

type TestResult = { ok: boolean; error: string | null; at: string; to: string | null };

const DEFAULT_PORT: Record<Security, number> = { starttls: 587, tls: 465, none: 25 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const schema = z
	.object({
		host: z.string(),
		port: z.string(),
		security: z.enum(["starttls", "tls", "none"]),
		username: z.string(),
		password: z.string(),
		clearPassword: z.boolean(),
		fromName: z.string(),
		fromAddress: z.string(),
		replyTo: z.string(),
	})
	.superRefine((v, ctx) => {
		const flag = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
		const port = Number(v.port);
		if (!v.host.trim()) flag("host", "Enter the mail server address.");
		if (!Number.isInteger(port) || port < 1 || port > 65535)
			flag("port", "Enter a port between 1 and 65535.");
		if (v.password && !v.username.trim()) flag("password", "Add the username that goes with this password.");
		if (!EMAIL.test(v.fromAddress.trim())) flag("fromAddress", "Enter the address emails come from.");
		if (v.replyTo.trim() && !EMAIL.test(v.replyTo.trim())) flag("replyTo", "Enter a valid email address.");
	});
type Values = z.infer<typeof schema>;

const testSchema = z.object({ recipient: z.string().trim().regex(EMAIL) });

const FALLBACK: Record<MailSettings["fallback"], string> = {
	organisation: "",
	smtp: "Until then, emails come from AttendAI's shared address.",
	development_mailbox: "Until then, emails go to the development mailbox at /dev/mail.",
	unavailable: "Until then, emails can't be sent: AttendAI has no shared mail server set up.",
};

function toValues(s: MailSettings): Values {
	return {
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

function normalise(next: MailSettings): MailSettings {
	return { ...next, lastTestAt: next.lastTestAt ? String(next.lastTestAt) : null };
}

function Optional() {
	return <span className="text-muted-foreground font-normal"> (optional)</span>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<fieldset className="grid gap-4 border-t pt-5 first:border-t-0 first:pt-0">
			<legend className="float-left mb-1 w-full text-sm font-semibold">{title}</legend>
			{children}
		</fieldset>
	);
}

export function MailSettingsForm({ initial, userEmail }: { initial: MailSettings; userEmail: string }) {
	const router = useRouter();
	const ids = { switch: useId(), security: useId(), recipient: useId() };
	const [saved, setSaved] = useState(initial);
	const [toggling, startToggle] = useTransition();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<Values>({
		resolver: zodResolver(schema),
		mode: "onChange",
		defaultValues: toValues(initial),
	});
	const values = useWatch({ control: form.control }) as Values;
	const { errors, isDirty: dirty, isSubmitted: attempted, isSubmitting: pending } = form.formState;
	const testForm = useForm<z.infer<typeof testSchema>>({
		resolver: zodResolver(testSchema),
		defaultValues: { recipient: userEmail },
	});
	const recipient = useWatch({ control: testForm.control, name: "recipient" });
	const testing = testForm.formState.isSubmitting;
	const [test, setTest] = useState<TestResult | null>(
		initial.lastTestAt
			? { ok: !initial.lastTestError, error: initial.lastTestError, at: initial.lastTestAt, to: null }
			: null,
	);

	// Missing fields are only flagged once someone tries to save, not while they're still typing.
	const show = (key: "host" | "port" | "password" | "fromAddress" | "replyTo") =>
		attempted || values[key].trim() !== "" ? errors[key]?.message : undefined;
	const recipientValid = EMAIL.test(recipient.trim());

	const save = form.handleSubmit(
		async (values) => {
			if (!dirty) return;
			setError(null);
			try {
				const next = normalise(
					await api<MailSettings>("/organisation/mail", {
						method: "PUT",
						json: {
							host: values.host.trim(),
							port: Number(values.port),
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
					}),
				);
				setSaved(next);
				form.reset(toValues(next));
				toast.success(
					saved.configured ? "Mail server details saved" : "Saved. Send a test email to check them.",
				);
				router.refresh();
			} catch (caught) {
				setError(errorMessage(caught));
			}
		},
		() => setError("Some details are missing or wrong. They're marked above."),
	);

	async function toggle(enabled: boolean) {
		try {
			const next = normalise(
				await api<MailSettings>("/organisation/mail/enabled", { method: "PUT", json: { enabled } }),
			);
			// Only the switch changed: keep any edits still being made to the details.
			setSaved(next);
			toast.success(enabled ? "Emails now go through your mail server" : "Stopped using your mail server");
			router.refresh();
		} catch (caught) {
			toast.error(errorMessage(caught));
		}
	}

	const sendTest = testForm.handleSubmit(async ({ recipient: to }) => {
		if (dirty || !saved.configured) return;
		try {
			const result = await api<{ ok: boolean; error: string | null; sentTo: string }>(
				"/organisation/mail/test",
				{
					method: "POST",
					json: { to },
				},
			);
			setTest({ ok: result.ok, error: result.error, at: new Date().toISOString(), to: result.sentTo });
		} catch (caught) {
			setTest({ ok: false, error: errorMessage(caught), at: new Date().toISOString(), to });
		}
	});

	const tested = test?.ok === true;
	const status = !saved.configured
		? "Fill in and save your server details below, then send a test email."
		: saved.enabled
			? `Invitations, consent links and notifications come from ${saved.fromAddress}. Password reset emails still come from AttendAI.`
			: `Your details are saved. ${FALLBACK[saved.fallback]}`;

	return (
		<div className="space-y-5">
			<Panel>
				<div className="flex items-start justify-between gap-4">
					<div className="min-w-0 space-y-1">
						<Label htmlFor={ids.switch} className="text-[0.9375rem] font-semibold tracking-[-0.01em]">
							Send from your own mail server
						</Label>
						<p className="text-muted-foreground text-sm">{status}</p>
						{saved.configured && !tested ? (
							<p className="text-late flex items-center gap-1.5 text-sm">
								<CircleAlert className="size-4 shrink-0" aria-hidden />
								{test ? "The last test email didn't go through." : "No test email has been sent yet."}
							</p>
						) : null}
					</div>
					<div className="flex shrink-0 items-center gap-2 pt-0.5">
						{toggling ? <Spinner className="size-4" /> : null}
						<Switch
							id={ids.switch}
							checked={saved.enabled}
							disabled={!saved.configured || toggling}
							onCheckedChange={(next) => startToggle(() => toggle(next))}
						/>
					</div>
				</div>
			</Panel>

			<form id="mail-settings" onSubmit={save} noValidate>
				<Panel
					title="Server details"
					description="The SMTP settings from your email provider or IT team, usually listed under SMTP or outgoing mail."
					footer={
						<SaveActions
							dirty={dirty}
							pending={pending}
							onDiscard={() => {
								form.reset(toValues(saved));
								setError(null);
							}}
							form="mail-settings"
						/>
					}
				>
					<div className="grid gap-5">
						<Group title="Connection">
							<div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_6rem_15rem]">
								<TextField
									label="SMTP server"
									placeholder="smtp.example.com"
									autoComplete="off"
									spellCheck={false}
									error={show("host")}
									{...form.register("host")}
								/>
								<Controller
									control={form.control}
									name="port"
									render={({ field }) => (
										<TextField
											label="Port"
											inputMode="numeric"
											{...field}
											onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 5))}
											error={show("port")}
										/>
									)}
								/>
								<FieldShell label="Encryption" htmlFor={ids.security}>
									<NativeSelect
										id={ids.security}
										className="h-10 w-full"
										{...form.register("security", {
											onChange: (e) => {
												const security = e.target.value as Security;
												// Move the port along with it while it's still one of the defaults.
												if (Object.values(DEFAULT_PORT).includes(Number(form.getValues("port")))) {
													form.setValue("port", String(DEFAULT_PORT[security]), {
														shouldDirty: true,
														shouldValidate: true,
													});
												}
											},
										})}
									>
										<NativeSelectOption value="starttls">STARTTLS, port 587</NativeSelectOption>
										<NativeSelectOption value="tls">SSL/TLS, port 465</NativeSelectOption>
										<NativeSelectOption value="none">None (local network only)</NativeSelectOption>
									</NativeSelect>
								</FieldShell>
							</div>
						</Group>

						<Group title="Sign-in">
							<div className="grid gap-4 @lg:grid-cols-2">
								<TextField
									label={
										<>
											Username
											<Optional />
										</>
									}
									autoComplete="off"
									spellCheck={false}
									hint="Usually your full email address."
									{...form.register("username", { deps: "password" })}
								/>
								<TextField
									label="Password"
									type="password"
									disabled={values.clearPassword}
									autoComplete="new-password"
									placeholder={
										values.clearPassword
											? "Will be removed when you save"
											: saved.hasPassword
												? "••••••••••"
												: ""
									}
									error={show("password")}
									labelAction={
										saved.hasPassword ? (
											<button
												type="button"
												className="text-primary focus-visible:ring-ring rounded-sm text-xs underline-offset-4 outline-none hover:underline focus-visible:ring-2"
												onClick={() => {
													form.setValue("clearPassword", !values.clearPassword, { shouldDirty: true });
													form.setValue("password", "", { shouldDirty: true, shouldValidate: true });
												}}
											>
												{values.clearPassword ? "Keep saved password" : "Remove saved password"}
											</button>
										) : undefined
									}
									hint={
										saved.hasPassword
											? "Saved and encrypted. Leave it blank to keep it."
											: "Stored encrypted and never shown again. Use an app password if your provider has them."
									}
									{...form.register("password")}
								/>
							</div>
						</Group>

						<Group title="Sender">
							<div className="grid gap-4 @lg:grid-cols-2 @2xl:grid-cols-3">
								<TextField
									label="From address"
									type="email"
									placeholder="attendance@example.com"
									error={show("fromAddress")}
									hint="Your provider has to allow sending from it."
									{...form.register("fromAddress")}
								/>
								<TextField
									label={
										<>
											From name
											<Optional />
										</>
									}
									maxLength={80}
									hint="Shown as the sender in inboxes."
									{...form.register("fromName")}
								/>
								<TextField
									label={
										<>
											Reply-to address
											<Optional />
										</>
									}
									type="email"
									error={show("replyTo")}
									hint="Where replies go, if not the from address."
									{...form.register("replyTo")}
								/>
							</div>
						</Group>

						{error ? <FormAlert>{error}</FormAlert> : null}
					</div>
				</Panel>
			</form>

			<Panel title="Send a test email" description="Checks the saved details by sending a short email.">
				<form onSubmit={sendTest} noValidate className="space-y-3">
					<div className="flex flex-col gap-2 @lg:flex-row @lg:items-end">
						<div className="min-w-0 flex-1 space-y-1.5">
							<Label htmlFor={ids.recipient}>Send it to</Label>
							<Input
								id={ids.recipient}
								type="email"
								aria-invalid={recipient && !recipientValid ? true : undefined}
								className="h-10"
								autoComplete="email"
								{...testForm.register("recipient")}
							/>
						</div>
						<Button
							type="submit"
							variant="outline"
							className="h-10"
							disabled={!saved.configured || dirty || testing || !recipientValid}
						>
							{testing ? <Spinner /> : <Send />}
							Send test email
						</Button>
					</div>
					{!saved.configured ? (
						<p className="text-muted-foreground text-sm">Save your server details first.</p>
					) : dirty ? (
						<p className="text-muted-foreground text-sm">Save your changes first, so the test uses them.</p>
					) : null}
					{test ? (
						<p
							role="status"
							className={cn("flex items-start gap-2 text-sm", test.ok ? "text-present" : "text-destructive")}
						>
							{test.ok ? (
								<CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
							) : (
								<CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
							)}
							<span>
								{test.ok
									? `Sent${test.to ? ` to ${test.to}` : ""}. If it doesn't arrive in a few minutes, check the spam folder.`
									: `Didn't go through: ${test.error}`}
								<span className="text-muted-foreground block text-xs">
									{new Date(test.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
								</span>
							</span>
						</p>
					) : null}
				</form>
			</Panel>
		</div>
	);
}
