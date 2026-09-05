"use client";

import { Input } from "@attendai/ui/components/input";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FieldShell, MinutesInput, ToggleRow } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { Panel, SaveActions } from "../_components/settings-ui";

export type AttendanceRules = {
	lateThresholdMinutes: number;
	windowOpensMinutesBefore: number;
	windowClosesMinutesAfter: number;
	checkInFace: boolean;
	checkInPin: boolean;
	checkInManual: boolean;
	biometricEnabled: boolean;
	livenessEnabled: boolean;
	faceThreshold: number | null;
	offlineGrantHours: number;
	attentionMinimumRate: number;
	attentionConsecutiveAbsences: number;
};

const whole = (min: number, max: number, unit: string) =>
	z
		.number({ error: `Enter a number of ${unit}.` })
		.int(`Use a whole number of ${unit}.`)
		.min(min, `Use ${min} to ${max} ${unit}.`)
		.max(max, `Use ${min} to ${max} ${unit}.`);

const schema = z
	.object({
		lateThresholdMinutes: whole(0, 120, "minutes"),
		windowOpensMinutesBefore: whole(0, 240, "minutes"),
		windowClosesMinutesAfter: whole(5, 480, "minutes"),
		checkInFace: z.boolean(),
		checkInPin: z.boolean(),
		checkInManual: z.boolean(),
		biometricEnabled: z.boolean(),
		livenessEnabled: z.boolean(),
		faceThreshold: z
			.string()
			.trim()
			.refine(
				(v) => v === "" || (Number(v) >= 0.36 && Number(v) <= 0.8),
				"Use a value from 0.36 to 0.80, or leave it blank.",
			),
		offlineGrantHours: whole(1, 336, "hours"),
		attentionPercent: whole(10, 100, "per cent"),
		attentionConsecutiveAbsences: whole(2, 10, "sessions"),
	})
	.refine((v) => v.checkInPin || v.checkInManual || (v.checkInFace && v.biometricEnabled), {
		message: "Keep at least one check-in method switched on.",
		path: ["checkInPin"],
	});

type FormValues = z.infer<typeof schema>;

function toForm(rules: AttendanceRules): FormValues {
	return {
		lateThresholdMinutes: rules.lateThresholdMinutes,
		windowOpensMinutesBefore: rules.windowOpensMinutesBefore,
		windowClosesMinutesAfter: rules.windowClosesMinutesAfter,
		checkInFace: rules.checkInFace,
		checkInPin: rules.checkInPin,
		checkInManual: rules.checkInManual,
		biometricEnabled: rules.biometricEnabled,
		livenessEnabled: rules.livenessEnabled,
		faceThreshold: rules.faceThreshold === null ? "" : rules.faceThreshold.toFixed(2),
		offlineGrantHours: rules.offlineGrantHours,
		attentionPercent: Math.round(rules.attentionMinimumRate * 100),
		attentionConsecutiveAbsences: rules.attentionConsecutiveAbsences,
	};
}

function fromForm(values: FormValues): AttendanceRules {
	return {
		lateThresholdMinutes: values.lateThresholdMinutes,
		windowOpensMinutesBefore: values.windowOpensMinutesBefore,
		windowClosesMinutesAfter: values.windowClosesMinutesAfter,
		checkInFace: values.checkInFace,
		checkInPin: values.checkInPin,
		checkInManual: values.checkInManual,
		biometricEnabled: values.biometricEnabled,
		livenessEnabled: values.livenessEnabled,
		faceThreshold: values.faceThreshold === "" ? null : Math.round(Number(values.faceThreshold) * 100) / 100,
		offlineGrantHours: values.offlineGrantHours,
		attentionMinimumRate: values.attentionPercent / 100,
		attentionConsecutiveAbsences: values.attentionConsecutiveAbsences,
	};
}

export function AttendanceRulesForm({ initial, canEdit }: { initial: AttendanceRules; canEdit: boolean }) {
	const router = useRouter();
	const ids = {
		late: useId(),
		opens: useId(),
		closes: useId(),
		threshold: useId(),
		hours: useId(),
		rate: useId(),
		absences: useId(),
	};
	const [saved, setSaved] = useState(initial);
	const [error, setError] = useState<string | null>(null);
	const form = useForm<FormValues>({
		resolver: zodResolver(schema),
		defaultValues: toForm(initial),
		mode: "onChange",
	});
	const { errors, isDirty, isSubmitting } = form.formState;
	const biometric = form.watch("biometricEnabled");

	const onSubmit = form.handleSubmit(async (values) => {
		setError(null);
		const next = fromForm(values);
		const changed = Object.fromEntries(
			(Object.keys(next) as (keyof AttendanceRules)[])
				.filter((key) => next[key] !== saved[key])
				.map((key) => [key, next[key]]),
		);
		if (Object.keys(changed).length === 0) {
			form.reset(toForm(saved));
			return;
		}
		try {
			await api("/organisation/settings", { method: "PATCH", json: changed });
			setSaved(next);
			form.reset(toForm(next));
			toast.success("Attendance rules saved");
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
		}
	});

	const toggle = (
		name: "checkInFace" | "checkInPin" | "checkInManual" | "biometricEnabled" | "livenessEnabled",
	) =>
		({
			checked: form.watch(name),
			onCheckedChange: (value: boolean) =>
				form.setValue(name, value, { shouldDirty: true, shouldValidate: true }),
			disabled: !canEdit,
		}) as const;

	const minutes = (
		name: "lateThresholdMinutes" | "windowOpensMinutesBefore" | "windowClosesMinutesAfter",
		id: string,
		min: number,
		max: number,
	) => (
		<Controller
			control={form.control}
			name={name}
			render={({ field }) => (
				<MinutesInput id={id} value={field.value} onChange={field.onChange} min={min} max={max} />
			)}
		/>
	);

	return (
		<form id="attendance-rules" noValidate onSubmit={onSubmit} className="space-y-5">
			<fieldset disabled={!canEdit} className="space-y-5">
				<Panel title="Timing" description="Times are counted from each session's start time.">
					<div className="grid gap-5 sm:grid-cols-3">
						<FieldShell
							label="Late after"
							htmlFor={ids.late}
							error={errors.lateThresholdMinutes?.message}
							hint="Check-ins after this are marked late."
						>
							{minutes("lateThresholdMinutes", ids.late, 0, 120)}
						</FieldShell>
						<FieldShell
							label="Check-in opens"
							htmlFor={ids.opens}
							error={errors.windowOpensMinutesBefore?.message}
							hint="Minutes before the start."
						>
							{minutes("windowOpensMinutesBefore", ids.opens, 0, 240)}
						</FieldShell>
						<FieldShell
							label="Check-in closes"
							htmlFor={ids.closes}
							error={errors.windowClosesMinutesAfter?.message}
							hint="Minutes after the start."
						>
							{minutes("windowClosesMinutesAfter", ids.closes, 5, 480)}
						</FieldShell>
					</div>
				</Panel>

				<Panel
					title="Check-in methods"
					description="Every learner needs at least one way to check in that doesn't use their face."
				>
					<div className="-my-3 divide-y">
						<ToggleRow
							title="Student PIN"
							description="Students type their student code and a personal PIN at the kiosk."
							{...toggle("checkInPin")}
						/>
						<ToggleRow
							title="Tutor check-in"
							description="A tutor confirms attendance at the kiosk or from their own device."
							{...toggle("checkInManual")}
						/>
					</div>
					{errors.checkInPin?.message ? (
						<p role="alert" className="text-destructive mt-3 text-sm">
							{errors.checkInPin.message}
						</p>
					) : null}
				</Panel>

				<Panel
					id="face"
					title="Face verification (experimental)"
					description="A prototype for consenting adult volunteers only. Face data is created and kept on the attendance device and never sent to the server."
				>
					<div className="-my-3 divide-y">
						<ToggleRow
							title="Allow face verification"
							description="Lets you record consent and enrol faces. If you switch it off, devices stop face check-in at their next sync and delete face data for the students on their roster."
							{...toggle("biometricEnabled")}
						/>
						<div className={cn(!biometric && "opacity-60")}>
							<ToggleRow
								title="Face check-in at the kiosk"
								description="Enrolled students who have consented can check in by looking at the camera."
								{...toggle("checkInFace")}
								disabled={!canEdit || !biometric}
							/>
						</div>
						<div className={cn(!biometric && "opacity-60")}>
							<ToggleRow
								title="Liveness check (experimental)"
								description="Asks for a small head turn before matching. It can't reliably tell a photo or video from a real face."
								{...toggle("livenessEnabled")}
								disabled={!canEdit || !biometric}
							/>
						</div>
					</div>
					<details className="group mt-4 rounded-md border">
						<summary className="focus-visible:ring-ring flex min-h-10 cursor-pointer items-center px-3 text-sm font-medium outline-none focus-visible:ring-2">
							Advanced: match threshold
						</summary>
						<div className="space-y-3 border-t px-3 py-3">
							<p className="flex items-start gap-2 text-sm">
								<AlertTriangle className="text-late mt-0.5 size-4 shrink-0" aria-hidden />
								<span>
									Raising the threshold rejects more genuine attempts. Lowering it makes it more likely the
									wrong person is accepted. Leave it blank unless you have tested a value on your own devices.
								</span>
							</p>
							<FieldShell
								label="Match threshold"
								htmlFor={ids.threshold}
								error={errors.faceThreshold?.message}
								hint="0.36 to 0.80. Leave blank to use the device default."
							>
								<Input
									id={ids.threshold}
									inputMode="decimal"
									placeholder="Device default"
									className="tabular w-36"
									disabled={!canEdit || !biometric}
									aria-invalid={errors.faceThreshold ? true : undefined}
									{...form.register("faceThreshold")}
								/>
							</FieldShell>
						</div>
					</details>
				</Panel>

				<Panel title="Working offline">
					<FieldShell
						label="Offline allowance"
						htmlFor={ids.hours}
						error={errors.offlineGrantHours?.message}
						hint="How long a device keeps taking check-ins without reaching your workspace, from 1 to 336 hours (14 days). Each device can override this."
					>
						<div className="flex items-center gap-2">
							<Input
								id={ids.hours}
								type="number"
								inputMode="numeric"
								min={1}
								max={336}
								className="tabular w-28"
								aria-invalid={errors.offlineGrantHours ? true : undefined}
								{...form.register("offlineGrantHours", { valueAsNumber: true })}
							/>
							<span className="text-muted-foreground text-sm">hours</span>
						</div>
					</FieldShell>
				</Panel>

				<Panel
					title="Needs attention"
					description="Students are flagged on the dashboard when either of these happens."
				>
					<div className="grid gap-5 sm:grid-cols-2">
						<FieldShell
							label="Attendance below"
							htmlFor={ids.rate}
							error={errors.attentionPercent?.message}
							hint="Over the last 60 days, once a student has at least 4 sessions."
						>
							<div className="flex items-center gap-2">
								<Input
									id={ids.rate}
									type="number"
									inputMode="numeric"
									min={10}
									max={100}
									className="tabular w-24"
									aria-invalid={errors.attentionPercent ? true : undefined}
									{...form.register("attentionPercent", { valueAsNumber: true })}
								/>
								<span className="text-muted-foreground text-sm">%</span>
							</div>
						</FieldShell>
						<FieldShell
							label="Absences in a row"
							htmlFor={ids.absences}
							error={errors.attentionConsecutiveAbsences?.message}
							hint="From 2 to 10 sessions."
						>
							<Input
								id={ids.absences}
								type="number"
								inputMode="numeric"
								min={2}
								max={10}
								className="tabular w-24"
								aria-invalid={errors.attentionConsecutiveAbsences ? true : undefined}
								{...form.register("attentionConsecutiveAbsences", { valueAsNumber: true })}
							/>
						</FieldShell>
					</div>
				</Panel>
			</fieldset>

			{error ? <FormAlert>{error}</FormAlert> : null}

			{canEdit ? (
				<div className="bg-background/95 sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t px-1 py-3">
					<SaveActions
						dirty={isDirty}
						pending={isSubmitting}
						onDiscard={() => {
							form.reset(toForm(saved));
							setError(null);
						}}
						form="attendance-rules"
					/>
				</div>
			) : null}
		</form>
	);
}
