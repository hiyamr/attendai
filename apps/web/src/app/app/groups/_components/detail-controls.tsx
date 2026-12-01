"use client";

import { Button } from "@attendai/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@attendai/ui/components/dialog";
import { Input } from "@attendai/ui/components/input";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, ArchiveRestore, CalendarPlus, UserMinus, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell, MinutesInput, WeekdayPicker } from "@/components/app/form-controls";
import { useCan, useOrg } from "@/components/app/org-context";
import { StudentPickerDialog } from "@/components/app/student-picker-dialog";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { localDateKey } from "@/lib/format";

export function ArchiveGroupButton({ id, name, archived }: { id: string; name: string; archived: boolean }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant={archived ? "default" : "outline"} onClick={() => setOpen(true)}>
				{archived ? <ArchiveRestore /> : <Archive />}
				{archived ? "Restore" : "Archive"}
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={archived ? `Restore ${name}?` : `Archive ${name}?`}
				description={
					archived
						? "The group becomes active again. Sessions cancelled when it was archived stay cancelled, so add new ones or a schedule if it is meeting again."
						: "Its future sessions are cancelled and it drops off the planner. Attendance history and members are kept, and you can restore it later."
				}
				confirmLabel={archived ? "Restore group" : "Archive group"}
				destructive={!archived}
				onConfirm={async () => {
					await api(`/groups/${id}/archive`, { method: "POST", json: { archived: !archived } });
					toast.success(archived ? `${name} restored.` : `${name} archived. Future sessions were cancelled.`);
					router.refresh();
				}}
			/>
		</>
	);
}

export function RemoveMemberButton({
	groupId,
	groupName,
	studentId,
	name,
}: {
	groupId: string;
	groupName: string;
	studentId: string;
	name: string;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={`Remove ${name} from ${groupName}`}
				onClick={() => setOpen(true)}
			>
				<UserMinus />
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Remove ${name} from ${groupName}?`}
				description="They come off the register for this group's upcoming sessions. Their past attendance stays on record."
				confirmLabel="Remove from group"
				destructive
				onConfirm={async () => {
					await api(`/groups/${groupId}/members/${studentId}`, { method: "DELETE" });
					toast.success(`${name} removed from ${groupName}.`);
					router.refresh();
				}}
			/>
		</>
	);
}

export function AddStudentsDialog({
	groupId,
	groupName,
	memberIds,
}: {
	groupId: string;
	groupName: string;
	memberIds: string[];
}) {
	const router = useRouter();
	const canWrite = useCan("students.write");
	const [open, setOpen] = useState(false);

	if (!canWrite) return null;

	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				<UserPlus />
				Add students
			</Button>
			<StudentPickerDialog
				open={open}
				onOpenChange={setOpen}
				title={`Add students to ${groupName}`}
				description="They will be expected at the group's upcoming sessions."
				excludeIds={memberIds}
				emptyMessage="Everyone active is already in this group."
				noMatchMessage="No active students match that search, or they are already in the group."
				onAdd={async (studentIds) => {
					const result = await api<{ added: number }>(`/groups/${groupId}/members`, {
						method: "POST",
						json: { studentIds },
					});
					toast.success(`Added ${result.added} student${result.added === 1 ? "" : "s"} to ${groupName}.`);
					router.refresh();
				}}
			/>
		</>
	);
}

const minutes = "Use between 10 and 720 minutes.";
const scheduleSchema = z
	.object({
		title: z.string().trim().max(120),
		weekdays: z.array(z.number()).min(1, "Choose at least one day."),
		startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time."),
		duration: z.number({ error: minutes }).int(minutes).min(10, minutes).max(720, minutes),
		startDate: z.string().min(1, "Choose the first date."),
		endDate: z.string(),
	})
	.refine((v) => !v.endDate || v.endDate >= v.startDate, {
		path: ["endDate"],
		message: "The end date must be after the start date.",
	});
type ScheduleValues = z.infer<typeof scheduleSchema>;

export function AddScheduleDialog({ groupId, groupName }: { groupId: string; groupName: string }) {
	const router = useRouter();
	const { timezone } = useOrg();
	const canWrite = useCan("sessions.write");
	const today = localDateKey(new Date(), timezone);
	const empty: ScheduleValues = {
		title: "",
		weekdays: [],
		startTime: "",
		duration: 60,
		startDate: today,
		endDate: "",
	};
	const [open, setOpen] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const form = useForm<ScheduleValues>({ resolver: zodResolver(scheduleSchema), defaultValues: empty });
	const startDate = useWatch({ control: form.control, name: "startDate" });
	const { errors, isSubmitting: pending } = form.formState;
	const ids = { title: useId(), time: useId(), duration: useId(), start: useId(), end: useId() };

	if (!canWrite) return null;

	function close(next: boolean) {
		if (!next) {
			form.reset(empty);
			setFailure(null);
		}
		setOpen(next);
	}

	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				<CalendarPlus />
				Add schedule
			</Button>
			<Dialog open={open} onOpenChange={close}>
				<DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
					<form
						noValidate
						className="grid gap-4"
						onSubmit={form.handleSubmit(async (values) => {
							setFailure(null);
							try {
								const created = await api<{ sessionsCreated: number }>("/schedules", {
									method: "POST",
									json: {
										groupId,
										title: values.title || undefined,
										weekdays: values.weekdays,
										startTime: values.startTime,
										durationMinutes: values.duration,
										startDate: values.startDate,
										endDate: values.endDate || null,
									},
								});
								toast.success(
									`Schedule added. ${created.sessionsCreated} session${created.sessionsCreated === 1 ? "" : "s"} are on the planner.`,
								);
								close(false);
								router.refresh();
							} catch (caught) {
								setFailure(errorMessage(caught));
							}
						})}
					>
						<DialogHeader>
							<DialogTitle>Add a weekly schedule</DialogTitle>
							<DialogDescription>
								Sessions for {groupName} are created on these days for the next eight weeks, and topped up as
								time goes on.
							</DialogDescription>
						</DialogHeader>
						{failure ? <FormAlert>{failure}</FormAlert> : null}
						<FieldShell label="Title (optional)" htmlFor={ids.title} hint={`Defaults to ${groupName}`}>
							<Input id={ids.title} maxLength={120} {...form.register("title")} />
						</FieldShell>
						<FieldShell label="Days" error={errors.weekdays?.message}>
							<Controller
								control={form.control}
								name="weekdays"
								render={({ field }) => <WeekdayPicker value={field.value} onChange={field.onChange} />}
							/>
						</FieldShell>
						<div className="grid gap-4 sm:grid-cols-2">
							<FieldShell label="Start time" htmlFor={ids.time} error={errors.startTime?.message}>
								<Input
									id={ids.time}
									type="time"
									aria-invalid={errors.startTime ? true : undefined}
									className="tabular"
									{...form.register("startTime")}
								/>
							</FieldShell>
							<FieldShell label="Length" htmlFor={ids.duration} error={errors.duration?.message}>
								<Controller
									control={form.control}
									name="duration"
									render={({ field }) => (
										<MinutesInput
											id={ids.duration}
											value={field.value}
											min={10}
											max={720}
											onChange={field.onChange}
										/>
									)}
								/>
							</FieldShell>
							<FieldShell label="First date" htmlFor={ids.start} error={errors.startDate?.message}>
								<Input id={ids.start} type="date" className="tabular" {...form.register("startDate")} />
							</FieldShell>
							<FieldShell
								label="Last date (optional)"
								htmlFor={ids.end}
								error={errors.endDate?.message}
								hint="Leave blank to keep going"
							>
								<Input
									id={ids.end}
									type="date"
									min={startDate}
									className="tabular"
									{...form.register("endDate")}
								/>
							</FieldShell>
						</div>
						<p className="text-muted-foreground text-xs">Times are in {timezone.replaceAll("_", " ")}.</p>
						<DialogFooter>
							<Button type="button" variant="ghost" onClick={() => close(false)} disabled={pending}>
								Cancel
							</Button>
							<Button type="submit" disabled={pending}>
								{pending ? <Spinner /> : null}
								Add schedule
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</>
	);
}

export function EndScheduleButton({ scheduleId, label }: { scheduleId: string; label: string }) {
	const router = useRouter();
	const canWrite = useCan("sessions.write");
	const [open, setOpen] = useState(false);
	if (!canWrite) return null;
	return (
		<>
			<Button size="xs" variant="ghost" onClick={() => setOpen(true)} aria-label={`End schedule: ${label}`}>
				End
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="End this schedule?"
				description="Future sessions from it that have not started are removed from the planner. Sessions already held, and their attendance, are kept."
				confirmLabel="End schedule"
				destructive
				onConfirm={async () => {
					await api(`/schedules/${scheduleId}/end`, { method: "POST" });
					toast.success("Schedule ended. Its future sessions were removed.");
					router.refresh();
				}}
			/>
		</>
	);
}
