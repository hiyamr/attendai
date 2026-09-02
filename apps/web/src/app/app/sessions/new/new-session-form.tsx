"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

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
	const [kind, setKind] = useState<"once" | "weekly">("once");
	const [title, setTitle] = useState("");
	const [groupId, setGroupId] = useState(defaultGroupId);
	const [date, setDate] = useState(today);
	const [startTime, setStartTime] = useState("16:00");
	const [duration, setDuration] = useState(60);
	const [late, setLate] = useState(lateThreshold);
	const [deviceId, setDeviceId] = useState("");
	const [notes, setNotes] = useState("");
	const [weekdays, setWeekdays] = useState<number[]>([]);
	const [endDate, setEndDate] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const groupName = groups.find((g) => g.id === groupId)?.name ?? "";

	async function submit(event: React.FormEvent) {
		event.preventDefault();
		setError(null);
		if (kind === "weekly" && !groupId) return setError("Weekly timetables belong to a group. Choose one.");
		if (kind === "weekly" && weekdays.length === 0) return setError("Choose at least one day of the week.");
		if (kind === "once" && !title.trim() && !groupName) return setError("Give the session a title.");
		setPending(true);
		try {
			if (kind === "once") {
				const created = await api<{ id: string }>("/sessions", {
					method: "POST",
					json: {
						title: title.trim() || groupName,
						groupId: groupId || null,
						date,
						startTime,
						durationMinutes: duration,
						lateThresholdMinutes: late,
						deviceId: deviceId || null,
						notes: notes || undefined,
					},
				});
				toast.success("Session created");
				router.push(`/app/sessions/${created.id}` as never);
			} else {
				const created = await api<{ sessionsCreated: number }>("/schedules", {
					method: "POST",
					json: {
						groupId,
						title: title.trim() || undefined,
						weekdays,
						startTime,
						durationMinutes: duration,
						startDate: date,
						endDate: endDate || null,
						deviceId: deviceId || null,
						lateThresholdMinutes: late === lateThreshold ? null : late,
					},
				});
				toast.success(`Timetable saved. ${created.sessionsCreated} sessions added.`);
				router.push(`/app/sessions?week=${date}` as never);
			}
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
			setPending(false);
		}
	}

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
						onClick={() => setKind(value)}
						className={cn(
							"focus-visible:ring-ring rounded-[5px] px-3.5 py-1.5 text-sm outline-none focus-visible:ring-2",
							kind === value ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{label}
					</button>
				))}
			</fieldset>

			{error ? <FormAlert>{error}</FormAlert> : null}

			<div className="grid gap-5 sm:grid-cols-2">
				<FieldShell label="Group" htmlFor={ids.group}>
					<NativeSelect
						id={ids.group}
						value={groupId}
						onChange={(e) => setGroupId(e.target.value)}
						className="w-full"
					>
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
					<Input
						id={ids.title}
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						placeholder={groupName || "Revision clinic"}
					/>
				</FieldShell>
			</div>

			{kind === "weekly" ? (
				<FieldShell label="Days">
					<WeekdayPicker value={weekdays} onChange={setWeekdays} />
				</FieldShell>
			) : null}

			<div className="grid gap-5 sm:grid-cols-3">
				<FieldShell label={kind === "once" ? "Date" : "Starting from"} htmlFor={ids.date}>
					<Input id={ids.date} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
				</FieldShell>
				<FieldShell label="Start time" htmlFor={ids.time}>
					<Input
						id={ids.time}
						type="time"
						value={startTime}
						onChange={(e) => setStartTime(e.target.value)}
						required
					/>
				</FieldShell>
				<FieldShell label="Duration" htmlFor={ids.duration}>
					<MinutesInput id={ids.duration} value={duration} onChange={setDuration} min={10} max={720} />
				</FieldShell>
			</div>

			{kind === "weekly" ? (
				<FieldShell
					label="Until"
					htmlFor={ids.until}
					hint="Optional. Leave blank to keep the timetable running."
				>
					<Input
						id={ids.until}
						type="date"
						value={endDate}
						min={date}
						onChange={(e) => setEndDate(e.target.value)}
						className="max-w-48"
					/>
				</FieldShell>
			) : null}

			<div className="grid gap-5 sm:grid-cols-2">
				<FieldShell label="Late after" htmlFor={ids.late} hint="Minutes after the start time.">
					<MinutesInput id={ids.late} value={late} onChange={setLate} max={120} />
				</FieldShell>
				<FieldShell
					label="Attendance device"
					htmlFor={ids.device}
					hint="Optional. Devices assigned to the group can take check-ins anyway."
				>
					<NativeSelect
						id={ids.device}
						value={deviceId}
						onChange={(e) => setDeviceId(e.target.value)}
						className="w-full"
					>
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
					<Textarea id={ids.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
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
