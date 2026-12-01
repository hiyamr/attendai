"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FieldShell, MinutesInput, WeekdayPicker } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

type Option = { id: string; name: string };

export function NewSessionForm({
	groups,
	devices,
	defaultGroupId,
	today,
	timezone,
	lateThreshold,
	canCreateWithoutGroup,
}: {
	groups: Option[];
	devices: Option[];
	defaultGroupId: string;
	today: string;
	timezone: string;
	lateThreshold: number;
	canCreateWithoutGroup: boolean;
}) {
	const router = useRouter();
	const ids = {
		title: useId(),
		group: useId(),
		date: useId(),
		time: useId(),
		duration: useId(),
		late: useId(),
		device: useId(),
		notes: useId(),
		until: useId(),
	};
	const schema = z
		.object({
			kind: z.enum(["once", "weekly"]),
			title: z.string(),
			groupId: z.string(),
			date: z.string(),
			startTime: z.string(),
			duration: z.number(),
			late: z.number(),
			deviceId: z.string(),
			notes: z.string(),
			weekdays: z.array(z.number()),
			endDate: z.string(),
		})
		.superRefine((v, ctx) => {
			const named = Boolean(groups.find((g) => g.id === v.groupId));
			if (v.kind === "weekly" && !v.groupId)
				ctx.addIssue({
					code: "custom",
					path: ["groupId"],
					message: "Weekly timetables belong to a group. Choose one.",
				});
			else if (v.kind === "weekly" && v.weekdays.length === 0)
				ctx.addIssue({ code: "custom", path: ["weekdays"], message: "Choose at least one day of the week." });
			else if (v.kind === "once" && !v.title.trim() && !named)
				ctx.addIssue({ code: "custom", path: ["title"], message: "Give the session a title." });
		});
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: {
			kind: "once",
			title: "",
			groupId: defaultGroupId,
			date: today,
			startTime: "16:00",
			duration: 60,
			late: lateThreshold,
			deviceId: "",
			notes: "",
			weekdays: [],
			endDate: "",
		},
	});
	const [kind, groupId, date] = useWatch({ control: form.control, name: ["kind", "groupId", "date"] });
	const { errors, isSubmitting, isSubmitSuccessful } = form.formState;
	const [error, setError] = useState<string | null>(null);
	// Stays busy after a successful save while the next page loads.
	const pending = isSubmitting || (isSubmitSuccessful && !error);
	const problem = errors.groupId?.message ?? errors.weekdays?.message ?? errors.title?.message;

	const groupName = groups.find((g) => g.id === groupId)?.name ?? "";

	const submit = form.handleSubmit(async (values) => {
		setError(null);
		try {
			if (values.kind === "once") {
				const created = await api<{ id: string }>("/sessions", {
					method: "POST",
					json: {
						title: values.title.trim() || groupName,
						groupId: values.groupId || null,
						date: values.date,
						startTime: values.startTime,
						durationMinutes: values.duration,
						lateThresholdMinutes: values.late,
						deviceId: values.deviceId || null,
						notes: values.notes || undefined,
					},
				});
				toast.success("Session created");
				router.push(`/app/sessions/${created.id}` as never);
			} else {
				const created = await api<{ sessionsCreated: number }>("/schedules", {
					method: "POST",
					json: {
						groupId: values.groupId,
						title: values.title.trim() || undefined,
						weekdays: values.weekdays,
						startTime: values.startTime,
						durationMinutes: values.duration,
						startDate: values.date,
						endDate: values.endDate || null,
						deviceId: values.deviceId || null,
						lateThresholdMinutes: values.late === lateThreshold ? null : values.late,
					},
				});
				toast.success(`Timetable saved. ${created.sessionsCreated} sessions added.`);
				router.push(`/app/sessions?week=${values.date}` as never);
			}
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
		}
	});

	return (
		<form onSubmit={submit} className="bg-surface space-y-6 rounded-lg border p-5 sm:p-6">
			<fieldset
				className="border-border-strong inline-flex rounded-md border p-0.5"
				aria-label="Session type"
			>
				{(
					[
						["once", "One-off"],
						["weekly", "Weekly timetable"],
					] as const
				).map(([value, label]) => (
					<button
						key={value}
						type="button"
						aria-pressed={kind === value}
						onClick={() => form.setValue("kind", value)}
						className={cn(
							"focus-visible:ring-ring rounded-[5px] px-3.5 py-1.5 text-sm outline-none focus-visible:ring-2",
							kind === value ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{label}
					</button>
				))}
			</fieldset>

			{error || problem ? <FormAlert>{error ?? problem}</FormAlert> : null}

			<div className="grid gap-5 sm:grid-cols-2">
				<FieldShell label="Group" htmlFor={ids.group}>
					<NativeSelect id={ids.group} className="w-full" {...form.register("groupId")}>
						{canCreateWithoutGroup && kind === "once" ? (
							<NativeSelectOption value="">No group</NativeSelectOption>
						) : null}
						{groups.map((g) => (
							<NativeSelectOption key={g.id} value={g.id}>
								{g.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</FieldShell>
				<FieldShell
					label="Title"
					htmlFor={ids.title}
					hint={groupName ? `Leave blank to use "${groupName}".` : undefined}
				>
					<Input id={ids.title} placeholder={groupName || "Revision clinic"} {...form.register("title")} />
				</FieldShell>
			</div>

			{kind === "weekly" ? (
				<FieldShell label="Days">
					<Controller
						control={form.control}
						name="weekdays"
						render={({ field }) => <WeekdayPicker value={field.value} onChange={field.onChange} />}
					/>
				</FieldShell>
			) : null}

			<div className="grid gap-5 sm:grid-cols-3">
				<FieldShell label={kind === "once" ? "Date" : "Starting from"} htmlFor={ids.date}>
					<Input id={ids.date} type="date" required {...form.register("date")} />
				</FieldShell>
				<FieldShell label="Start time" htmlFor={ids.time}>
					<Input id={ids.time} type="time" required {...form.register("startTime")} />
				</FieldShell>
				<FieldShell label="Duration" htmlFor={ids.duration}>
					<Controller
						control={form.control}
						name="duration"
						render={({ field }) => (
							<MinutesInput
								id={ids.duration}
								value={field.value}
								onChange={field.onChange}
								min={10}
								max={720}
							/>
						)}
					/>
				</FieldShell>
			</div>

			{kind === "weekly" ? (
				<FieldShell
					label="Until"
					htmlFor={ids.until}
					hint="Optional. Leave blank to keep the timetable running."
				>
					<Input id={ids.until} type="date" min={date} className="max-w-48" {...form.register("endDate")} />
				</FieldShell>
			) : null}

			<div className="grid gap-5 sm:grid-cols-2">
				<FieldShell label="Late after" htmlFor={ids.late} hint="Minutes after the start time.">
					<Controller
						control={form.control}
						name="late"
						render={({ field }) => (
							<MinutesInput id={ids.late} value={field.value} onChange={field.onChange} max={120} />
						)}
					/>
				</FieldShell>
				<FieldShell
					label="Attendance device"
					htmlFor={ids.device}
					hint="Optional. Devices assigned to the group can take check-ins anyway."
				>
					<NativeSelect id={ids.device} className="w-full" {...form.register("deviceId")}>
						<NativeSelectOption value="">Any device for this group</NativeSelectOption>
						{devices.map((d) => (
							<NativeSelectOption key={d.id} value={d.id}>
								{d.name}
							</NativeSelectOption>
						))}
					</NativeSelect>
				</FieldShell>
			</div>

			{kind === "once" ? (
				<FieldShell label="Notes" htmlFor={ids.notes} hint="Visible to tutors only.">
					<Textarea id={ids.notes} rows={3} {...form.register("notes")} />
				</FieldShell>
			) : null}

			<div className="flex flex-wrap items-center gap-3 border-t pt-5">
				<Button type="submit" disabled={pending}>
					{pending ? <Spinner /> : null}
					{kind === "once" ? "Create session" : "Save timetable"}
				</Button>
				<p className="text-muted-foreground text-xs">Times are in {timezone.replaceAll("_", " ")}.</p>
			</div>
		</form>
	);
}
