"use client";

import type { OnboardingState } from "@attendai/db/schema";
import { groupFields } from "@attendai/shared/inputs";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import {
	ColourPicker,
	FieldShell,
	MinutesInput,
	TimezoneSelect,
	ToggleRow,
	WeekdayPicker,
} from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

const STEPS = [
	{ id: "workspace", title: "Workspace", description: "Name your organisation" },
	{ id: "preferences", title: "Attendance rules", description: "Lateness and check-in methods" },
	{ id: "group", title: "First group", description: "A class and its timetable" },
	{ id: "students", title: "Students", description: "Who attends that group" },
	{ id: "device", title: "Attendance device", description: "Connect this laptop" },
	{ id: "session", title: "First session", description: "Take attendance" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

type Initial = {
	organizationName: string;
	role: string;
	onboarding: OnboardingState;
	progress: { hasGroup: boolean; hasStudents: boolean; hasDevice: boolean; hasSession: boolean };
	groups: { id: string; name: string; colour: string }[];
	settings: {
		timezone: string;
		lateThresholdMinutes: number;
		windowOpensMinutesBefore: number;
		windowClosesMinutesAfter: number;
		checkInFace: boolean;
		checkInPin: boolean;
		checkInManual: boolean;
		biometricEnabled: boolean;
	};
} | null;

export function OnboardingFlow({ userName, initial }: { userName: string; initial: Initial }) {
	const router = useRouter();
	const done = new Set<StepId>(initial ? ["workspace", ...(initial.onboarding.completed as StepId[])] : []);
	if (initial?.progress.hasGroup) done.add("group");
	if (initial?.progress.hasStudents) done.add("students");
	if (initial?.progress.hasDevice) done.add("device");
	if (initial?.progress.hasSession) done.add("session");
	const skipped = new Set<StepId>((initial?.onboarding.skipped ?? []) as StepId[]);
	const firstOpen = STEPS.find((s) => !done.has(s.id) && !skipped.has(s.id))?.id ?? "session";
	const [current, setCurrent] = useState<StepId>(initial ? firstOpen : "workspace");
	const [groupId, setGroupId] = useState<string | null>(initial?.groups[0]?.id ?? null);

	async function record(change: { complete?: StepId; skip?: StepId }) {
		await api("/organisation/onboarding", { method: "POST", json: change }).catch(() => undefined);
	}

	function advance(from: StepId) {
		const index = STEPS.findIndex((s) => s.id === from);
		const next = STEPS[index + 1];
		if (next) setCurrent(next.id);
		else {
			router.push("/app");
			router.refresh();
		}
		router.refresh();
	}

	async function skip(step: StepId) {
		await record({ skip: step });
		advance(step);
	}

	const firstName = userName.split(" ")[0] ?? userName;

	return (
		<div className="grid gap-10 lg:grid-cols-[16rem_1fr] lg:gap-14">
			<div className="space-y-6">
				<div className="space-y-1.5">
					<h1 className="text-2xl font-semibold tracking-[-0.025em]">
						{initial ? "Finish setting up" : `Welcome, ${firstName}`}
					</h1>
					<p className="text-muted-foreground text-sm">
						There are six steps. Skip any you like and finish them later from the dashboard.
					</p>
				</div>
				<ol className="space-y-1">
					{STEPS.map((step, index) => {
						const isDone = done.has(step.id);
						const isCurrent = current === step.id;
						const locked = !initial && step.id !== "workspace";
						return (
							<li key={step.id}>
								<button
									type="button"
									disabled={locked}
									onClick={() => setCurrent(step.id)}
									aria-current={isCurrent ? "step" : undefined}
									className={cn(
										"focus-visible:ring-ring flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50",
										isCurrent ? "bg-surface shadow-[inset_0_0_0_1px_var(--border-strong)]" : "hover:bg-muted",
									)}
								>
									<span
										className={cn(
											"tabular grid size-6 shrink-0 place-items-center rounded-[5px] border text-xs font-medium",
											isDone
												? "border-primary bg-primary text-primary-foreground"
												: skipped.has(step.id)
													? "border-border-strong text-muted-foreground border-dashed"
													: isCurrent
														? "border-foreground/50"
														: "border-border-strong text-muted-foreground",
										)}
									>
										{isDone ? <Check className="size-3.5" strokeWidth={2.5} /> : index + 1}
									</span>
									<span className="min-w-0">
										<span className="block text-sm font-medium">{step.title}</span>
										<span className="text-muted-foreground block truncate text-xs">
											{skipped.has(step.id) && !isDone ? "Skipped for now" : step.description}
										</span>
									</span>
								</button>
							</li>
						);
					})}
				</ol>
			</div>

			<div className="bg-surface min-w-0 rounded-lg border p-5 sm:p-8">
				{current === "workspace" && (
					<WorkspaceStep
						existing={initial?.organizationName ?? null}
						onDone={() => {
							router.refresh();
							setCurrent("preferences");
						}}
					/>
				)}
				{current === "preferences" && initial && (
					<PreferencesStep
						initial={initial.settings}
						onDone={async () => {
							await record({ complete: "preferences" });
							advance("preferences");
						}}
						onSkip={() => skip("preferences")}
					/>
				)}
				{current === "preferences" && !initial && <Loading />}
				{current === "group" && (
					<GroupStep
						timezone={initial?.settings.timezone ?? "Europe/London"}
						onDone={async (id) => {
							setGroupId(id);
							await record({ complete: "group" });
							advance("group");
						}}
						onSkip={() => skip("group")}
					/>
				)}
				{current === "students" && (
					<StudentsStep
						groupId={groupId}
						groups={initial?.groups ?? []}
						onDone={async () => {
							await record({ complete: "students" });
							advance("students");
						}}
						onSkip={() => skip("students")}
					/>
				)}
				{current === "device" && (
					<DeviceStep
						canManage={initial?.role !== "tutor"}
						onDone={async () => {
							await record({ complete: "device" });
							advance("device");
						}}
						onSkip={() => skip("device")}
					/>
				)}
				{current === "session" && (
					<SessionStep
						groupId={groupId}
						onSkip={async () => {
							await record({ skip: "session" });
							router.push("/app");
						}}
					/>
				)}
			</div>
		</div>
	);
}

function Loading() {
	return (
		<div className="text-muted-foreground grid min-h-40 place-items-center">
			<Spinner />
		</div>
	);
}

function StepHeading({ title, children }: { title: string; children?: React.ReactNode }) {
	return (
		<div className="mb-6 space-y-1.5">
			<h2 className="text-xl font-semibold tracking-[-0.02em]">{title}</h2>
			{children ? <p className="text-muted-foreground max-w-xl text-sm">{children}</p> : null}
		</div>
	);
}

function StepActions({
	pending,
	label,
	onSkip,
	disabled,
}: {
	pending: boolean;
	label: string;
	onSkip?: () => void;
	disabled?: boolean;
}) {
	return (
		<div className="mt-8 flex flex-wrap items-center gap-3 border-t pt-5">
			<Button type="submit" disabled={pending || disabled}>
				{pending ? <Spinner /> : null}
				{label}
			</Button>
			{onSkip ? (
				<Button type="button" variant="ghost" onClick={onSkip} disabled={pending}>
					Skip for now
				</Button>
			) : null}
		</div>
	);
}

function slugify(value: string) {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^\w\s-]/g, "")
		.trim()
		.replace(/[\s_]+/g, "-")
		.slice(0, 48);
}

const workspaceSchema = z.object({
	name: z.string().trim().min(1, "Enter a name for your organisation."),
	timezone: z.string(),
});

function WorkspaceStep({ existing, onDone }: { existing: string | null; onDone: () => void }) {
	const nameId = useId();
	const tzId = useId();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof workspaceSchema>>({
		resolver: zodResolver(workspaceSchema),
		defaultValues: {
			name: "",
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
		},
	});
	const { errors, isSubmitting } = form.formState;
	const problem = error ?? errors.name?.message;

	if (existing) {
		return (
			<div>
				<StepHeading title={`${existing} is ready`}>
					Your workspace exists. Continue with the next step, or create another organisation from the
					organisation menu later.
				</StepHeading>
				<Button onClick={onDone}>Continue</Button>
			</div>
		);
	}

	return (
		<form
			onSubmit={form.handleSubmit(async ({ name, timezone }) => {
				setError(null);
				const slug = `${slugify(name) || "workspace"}-${Math.random().toString(36).slice(2, 6)}`;
				const result = await authClient.organization.create({ name, slug });
				if (result.error || !result.data) {
					setError(result.error?.message ?? "The organisation could not be created.");
					return;
				}
				await authClient.organization.setActive({ organizationId: result.data.id });
				await api("/organisation/settings", { method: "PATCH", json: { timezone } }).catch(() => undefined);
				await api("/organisation/onboarding", { method: "POST", json: { complete: "workspace" } }).catch(
					() => undefined,
				);
				onDone();
			})}
		>
			<StepHeading title="Name your workspace">
				Use the name your students know. If you tutor on your own, your own name is fine.
			</StepHeading>
			{problem ? (
				<div className="mb-4">
					<FormAlert>{problem}</FormAlert>
				</div>
			) : null}
			<div className="grid max-w-md gap-5">
				<FieldShell label="Organisation name" htmlFor={nameId}>
					<Input
						id={nameId}
						placeholder="Northfield Tutoring"
						autoComplete="organization"
						className="h-10"
						{...form.register("name")}
					/>
				</FieldShell>
				<FieldShell
					label="Time zone"
					htmlFor={tzId}
					hint="Session times, lateness and reports use this time zone, including clock changes."
				>
					<Controller
						control={form.control}
						name="timezone"
						render={({ field }) => <TimezoneSelect id={tzId} value={field.value} onChange={field.onChange} />}
					/>
				</FieldShell>
			</div>
			<StepActions pending={isSubmitting} label="Create workspace" />
		</form>
	);
}

// The server checks the ranges; this only shapes the values.
const preferencesSchema = z.object({
	timezone: z.string(),
	lateThresholdMinutes: z.number(),
	windowOpensMinutesBefore: z.number(),
	windowClosesMinutesAfter: z.number(),
	checkInFace: z.boolean(),
	checkInPin: z.boolean(),
	checkInManual: z.boolean(),
	biometricEnabled: z.boolean(),
});

function PreferencesStep({
	initial,
	onDone,
	onSkip,
}: {
	initial: NonNullable<Initial>["settings"];
	onDone: () => Promise<void>;
	onSkip: () => void;
}) {
	const lateId = useId();
	const opensId = useId();
	const closesId = useId();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof preferencesSchema>>({
		resolver: zodResolver(preferencesSchema),
		defaultValues: initial,
	});
	const [checkInPin, checkInManual, checkInFace, biometricEnabled] = useWatch({
		control: form.control,
		name: ["checkInPin", "checkInManual", "checkInFace", "biometricEnabled"],
	});
	const noMethod = !checkInPin && !checkInManual && !(checkInFace && biometricEnabled);

	return (
		<form
			onSubmit={form.handleSubmit(async ({ timezone: _tz, ...rest }) => {
				setError(null);
				try {
					await api("/organisation/settings", { method: "PATCH", json: rest });
					await onDone();
				} catch (caught) {
					setError(errorMessage(caught));
				}
			})}
		>
			<StepHeading title="Attendance rules">
				These apply to every group unless you override them for a particular group. You can change them any
				time in settings.
			</StepHeading>
			{error ? (
				<div className="mb-4">
					<FormAlert>{error}</FormAlert>
				</div>
			) : null}
			<div className="grid gap-5 sm:grid-cols-3">
				<FieldShell label="Late after" htmlFor={lateId} hint="Minutes after the start time.">
					<Controller
						control={form.control}
						name="lateThresholdMinutes"
						render={({ field }) => (
							<MinutesInput id={lateId} value={field.value} onChange={field.onChange} max={120} />
						)}
					/>
				</FieldShell>
				<FieldShell label="Check-in opens" htmlFor={opensId} hint="Minutes before the start.">
					<Controller
						control={form.control}
						name="windowOpensMinutesBefore"
						render={({ field }) => (
							<MinutesInput id={opensId} value={field.value} onChange={field.onChange} max={240} />
						)}
					/>
				</FieldShell>
				<FieldShell label="Check-in closes" htmlFor={closesId} hint="Minutes after the start.">
					<Controller
						control={form.control}
						name="windowClosesMinutesAfter"
						render={({ field }) => (
							<MinutesInput id={closesId} value={field.value} onChange={field.onChange} min={5} />
						)}
					/>
				</FieldShell>
			</div>
			<div className="mt-6 divide-y border-y">
				<ToggleRow
					title="Student PIN"
					description="Students type their student code and a personal PIN at the kiosk."
					checked={checkInPin}
					onCheckedChange={(v) => form.setValue("checkInPin", v)}
				/>
				<ToggleRow
					title="Tutor check-in"
					description="A tutor confirms attendance at the kiosk or from their own device."
					checked={checkInManual}
					onCheckedChange={(v) => form.setValue("checkInManual", v)}
				/>
				<ToggleRow
					title="Face verification (experimental)"
					description="Optional, and only for adults who have agreed to it. Face data stays on the attendance device."
					checked={biometricEnabled && checkInFace}
					onCheckedChange={(v) => {
						form.setValue("biometricEnabled", v);
						form.setValue("checkInFace", v);
					}}
				/>
			</div>
			{noMethod ? (
				<p className="text-destructive mt-3 text-sm">Keep at least one check-in method switched on.</p>
			) : null}
			<StepActions
				pending={form.formState.isSubmitting}
				label="Save and continue"
				onSkip={onSkip}
				disabled={noMethod}
			/>
		</form>
	);
}

const groupSchema = z.object({
	name: groupFields.name,
	colour: groupFields.colour,
	weekdays: z.array(z.number()),
	startTime: z.string(),
	duration: z.number(),
	startDate: z.string(),
});

function GroupStep({
	timezone,
	onDone,
	onSkip,
}: {
	timezone: string;
	onDone: (groupId: string) => Promise<void>;
	onSkip: () => void;
}) {
	const nameId = useId();
	const timeId = useId();
	const durationId = useId();
	const startId = useId();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof groupSchema>>({
		resolver: zodResolver(groupSchema),
		defaultValues: {
			name: "",
			colour: "moss",
			weekdays: [],
			startTime: "16:00",
			duration: 60,
			startDate: new Date().toLocaleDateString("en-CA", { timeZone: timezone }),
		},
	});
	const { errors, isSubmitting } = form.formState;
	const problem = error ?? errors.name?.message;

	return (
		<form
			onSubmit={form.handleSubmit(async ({ name, colour, weekdays, startTime, duration, startDate }) => {
				setError(null);
				try {
					const group = await api<{ id: string }>("/groups", {
						method: "POST",
						json: { name, colour },
					});
					if (weekdays.length) {
						await api("/schedules", {
							method: "POST",
							json: {
								groupId: group.id,
								weekdays,
								startTime,
								durationMinutes: duration,
								startDate,
								endDate: null,
							},
						});
					}
					await onDone(group.id);
				} catch (caught) {
					setError(errorMessage(caught));
				}
			})}
		>
			<StepHeading title="Create your first group">
				A group is a class, course or set of learners who meet together. Students can belong to several
				groups.
			</StepHeading>
			{problem ? (
				<div className="mb-4">
					<FormAlert>{problem}</FormAlert>
				</div>
			) : null}
			<div className="grid gap-5">
				<FieldShell label="Group name" htmlFor={nameId} className="max-w-md">
					<Input id={nameId} placeholder="GCSE Maths, Year 11" {...form.register("name")} />
				</FieldShell>
				<FieldShell label="Colour" hint="Used on the timetable and reports so groups are easy to tell apart.">
					<Controller
						control={form.control}
						name="colour"
						render={({ field }) => <ColourPicker value={field.value} onChange={field.onChange} />}
					/>
				</FieldShell>
				<div className="space-y-3 rounded-md border border-dashed p-4">
					<div>
						<p className="text-sm font-medium">Weekly timetable</p>
						<p className="text-muted-foreground text-xs">
							Optional. We add sessions eight weeks ahead, and their times stay put when the clocks change.
						</p>
					</div>
					<Controller
						control={form.control}
						name="weekdays"
						render={({ field }) => <WeekdayPicker value={field.value} onChange={field.onChange} />}
					/>
					<div className="flex flex-wrap gap-4">
						<FieldShell label="Starts at" htmlFor={timeId}>
							<Input id={timeId} type="time" className="w-32" {...form.register("startTime")} />
						</FieldShell>
						<FieldShell label="Duration" htmlFor={durationId}>
							<Controller
								control={form.control}
								name="duration"
								render={({ field }) => (
									<MinutesInput
										id={durationId}
										value={field.value}
										onChange={field.onChange}
										min={10}
										max={720}
									/>
								)}
							/>
						</FieldShell>
						<FieldShell label="From" htmlFor={startId}>
							<Input id={startId} type="date" className="w-40" {...form.register("startDate")} />
						</FieldShell>
					</div>
				</div>
			</div>
			<StepActions pending={isSubmitting} label="Create group" onSkip={onSkip} />
		</form>
	);
}

const emptyRow = { givenName: "", familyName: "" };
const studentsSchema = z.object({
	rows: z
		.array(z.object({ givenName: z.string(), familyName: z.string() }))
		.refine((rows) => rows.some((r) => r.givenName.trim()), "Add at least one student, or skip this step."),
});

function StudentsStep({
	groupId,
	groups,
	onDone,
	onSkip,
}: {
	groupId: string | null;
	groups: { id: string; name: string }[];
	onDone: () => Promise<void>;
	onSkip: () => void;
}) {
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof studentsSchema>>({
		resolver: zodResolver(studentsSchema),
		defaultValues: { rows: [emptyRow, emptyRow, emptyRow] },
	});
	const rows = useFieldArray({ control: form.control, name: "rows" });
	const values = useWatch({ control: form.control, name: "rows" });
	const { errors, isSubmitting } = form.formState;
	const problem = error ?? errors.rows?.root?.message ?? errors.rows?.message;
	const target = groupId ?? groups[0]?.id ?? null;
	const filled = values.filter((r) => r.givenName.trim());

	return (
		<form
			onSubmit={form.handleSubmit(async (submitted) => {
				const filled = submitted.rows.filter((r) => r.givenName.trim());
				setError(null);
				try {
					for (const row of filled) {
						await api("/students", {
							method: "POST",
							json: {
								givenName: row.givenName.trim(),
								familyName: row.familyName.trim(),
								groupIds: target ? [target] : undefined,
							},
						});
					}
					toast.success(`${filled.length} student${filled.length === 1 ? "" : "s"} added`);
					await onDone();
				} catch (caught) {
					setError(errorMessage(caught));
				}
			})}
		>
			<StepHeading title="Add your students">
				Each student gets a short code they use at the kiosk. You can import a spreadsheet later from the
				students page.
			</StepHeading>
			{problem ? (
				<div className="mb-4">
					<FormAlert>{problem}</FormAlert>
				</div>
			) : null}
			<div className="space-y-2">
				<div className="text-muted-foreground grid grid-cols-[1fr_1fr_2.25rem] gap-2 text-xs">
					<span>Given name</span>
					<span>Family name</span>
				</div>
				{rows.fields.map((row, index) => (
					<div key={row.id} className="grid grid-cols-[1fr_1fr_2.25rem] gap-2">
						<Input
							aria-label={`Given name, row ${index + 1}`}
							{...form.register(`rows.${index}.givenName`)}
						/>
						<Input
							aria-label={`Family name, row ${index + 1}`}
							{...form.register(`rows.${index}.familyName`)}
						/>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={`Remove row ${index + 1}`}
							disabled={rows.fields.length === 1}
							onClick={() => rows.remove(index)}
						>
							<Trash2 />
						</Button>
					</div>
				))}
				<Button type="button" variant="outline" size="sm" onClick={() => rows.append(emptyRow)}>
					<Plus />
					Add another
				</Button>
			</div>
			{!target ? (
				<p className="text-muted-foreground mt-4 text-sm">
					These students will not be in a group yet. Create a group first if you want them on a timetable.
				</p>
			) : null}
			<StepActions
				pending={isSubmitting}
				label={
					filled.length ? `Add ${filled.length} student${filled.length === 1 ? "" : "s"}` : "Add students"
				}
				onSkip={onSkip}
			/>
		</form>
	);
}

function DeviceStep({
	canManage,
	onDone,
	onSkip,
}: {
	canManage: boolean;
	onDone: () => Promise<void>;
	onSkip: () => void;
}) {
	const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
	const [pending, startTransition] = useTransition();
	const [error, setError] = useState<string | null>(null);

	return (
		<div>
			<StepHeading title="Connect this laptop as an attendance device">
				The kiosk runs in this browser. A small AttendAI program on the same laptop looks after the camera and
				keeps check-ins until they reach your workspace.
			</StepHeading>
			<ol className="space-y-4 text-sm">
				<li className="flex gap-3">
					<span className="grid size-6 shrink-0 place-items-center rounded-[5px] border text-xs font-medium">
						1
					</span>
					<div className="space-y-1.5">
						<p>Start the local service. In the project folder, run:</p>
						<code className="bg-muted block rounded-md border px-3 py-2 text-[0.8125rem]">
							pnpm dev:vision
						</code>
					</div>
				</li>
				<li className="flex gap-3">
					<span className="grid size-6 shrink-0 place-items-center rounded-[5px] border text-xs font-medium">
						2
					</span>
					<div className="space-y-2">
						<p>Generate a one-time pairing code. It expires after 10 minutes.</p>
						{code ? (
							<div className="flex flex-wrap items-center gap-3">
								<span className="border-primary/40 bg-primary-soft text-primary tabular rounded-md border px-3 py-1.5 text-lg font-semibold tracking-[0.12em]">
									{code.code}
								</span>
								<Button
									variant="ghost"
									size="sm"
									onClick={() => {
										void navigator.clipboard.writeText(code.code);
										toast.success("Pairing code copied");
									}}
								>
									<Copy />
									Copy
								</Button>
							</div>
						) : (
							<Button
								variant="outline"
								disabled={!canManage || pending}
								onClick={() =>
									startTransition(async () => {
										setError(null);
										try {
											setCode(
												await api("/devices/pairing-codes", { method: "POST", json: { groupIds: [] } }),
											);
										} catch (caught) {
											setError(errorMessage(caught));
										}
									})
								}
							>
								{pending ? <Spinner /> : null}
								Generate pairing code
							</Button>
						)}
						{!canManage ? (
							<p className="text-muted-foreground text-xs">
								Ask an administrator to generate a pairing code.
							</p>
						) : null}
						{error ? <p className="text-destructive text-sm">{error}</p> : null}
					</div>
				</li>
				<li className="flex gap-3">
					<span className="grid size-6 shrink-0 place-items-center rounded-[5px] border text-xs font-medium">
						3
					</span>
					<div className="space-y-1.5">
						<p>
							Open the kiosk, enter the code and choose a device passphrase. Keep the passphrase somewhere
							safe; staff need it to start the kiosk. For the staff tools, each person sets their own kiosk
							passphrase in Settings, then Profile.
						</p>
						<Link
							href="/kiosk"
							target="_blank"
							className="text-primary font-medium underline-offset-4 hover:underline"
						>
							Open the kiosk in a new tab
						</Link>
					</div>
				</li>
			</ol>
			<div className="mt-8 flex flex-wrap items-center gap-3 border-t pt-5">
				<Button onClick={() => void onDone()}>I have paired the device</Button>
				<Button variant="ghost" onClick={onSkip}>
					Skip for now
				</Button>
			</div>
		</div>
	);
}

function SessionStep({ groupId, onSkip }: { groupId: string | null; onSkip: () => void }) {
	const router = useRouter();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	return (
		<div>
			<StepHeading title="Take attendance for the first time">
				Start a session now and try a check-in. Students use the kiosk, or you can mark them yourself on the
				session page.
			</StepHeading>
			{error ? (
				<div className="mb-4">
					<FormAlert>{error}</FormAlert>
				</div>
			) : null}
			<div className="flex flex-wrap items-center gap-3">
				<Button
					disabled={pending}
					onClick={async () => {
						setPending(true);
						setError(null);
						try {
							const now = new Date();
							const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
							const date = now.toLocaleDateString("en-CA", { timeZone: timezone });
							const time = now.toLocaleTimeString("en-GB", {
								hour: "2-digit",
								minute: "2-digit",
								hourCycle: "h23",
							});
							const session = await api<{ id: string }>("/sessions", {
								method: "POST",
								json: { title: "First session", groupId, date, startTime: time, durationMinutes: 60 },
							});
							await api(`/sessions/${session.id}/start`, { method: "POST" });
							await api("/organisation/onboarding", { method: "POST", json: { complete: "session" } });
							router.push(`/app/sessions/${session.id}` as never);
						} catch (caught) {
							setError(errorMessage(caught));
							setPending(false);
						}
					}}
				>
					{pending ? <Spinner /> : null}
					Start a session now
				</Button>
				<Button variant="ghost" onClick={onSkip}>
					Go to the dashboard
				</Button>
			</div>
		</div>
	);
}
