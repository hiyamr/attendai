"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@attendai/ui/components/dialog";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import { Archive, ArchiveRestore, CalendarPlus, Search, UserMinus, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell, MinutesInput, WeekdayPicker } from "@/components/app/form-controls";
import { useCan, useOrg } from "@/components/app/org-context";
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

type StudentHit = { id: string; name: string; code: string };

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
	const [term, setTerm] = useState("");
	const [debounced, setDebounced] = useState("");
	const [selected, setSelected] = useState<Map<string, StudentHit>>(new Map());
	const [pending, setPending] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const searchId = useId();
	const listId = useId();

	useEffect(() => {
		const timer = setTimeout(() => setDebounced(term.trim()), 250);
		return () => clearTimeout(timer);
	}, [term]);

	const query = useQuery({
		queryKey: ["students-search", debounced],
		enabled: open,
		queryFn: () =>
			api<{ items: StudentHit[]; total: number }>(
				`/students?status=active&pageSize=50${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}`,
			),
	});
	const existing = new Set(memberIds);
	const hits = (query.data?.items ?? []).filter((s) => !existing.has(s.id));

	if (!canWrite) return null;

	function close(next: boolean) {
		if (!next) {
			setTerm("");
			setSelected(new Map());
			setFailure(null);
		}
		setOpen(next);
	}

	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				<UserPlus />
				Add students
			</Button>
			<Dialog open={open} onOpenChange={close}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Add students to {groupName}</DialogTitle>
						<DialogDescription>They will be expected at the group's upcoming sessions.</DialogDescription>
					</DialogHeader>
					<div className="relative">
						<Label htmlFor={searchId} className="sr-only">
							Search students
						</Label>
						<Search
							className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
							aria-hidden
						/>
						<Input
							id={searchId}
							type="search"
							value={term}
							onChange={(e) => setTerm(e.target.value)}
							placeholder="Search by name or code"
							className="pl-8"
							autoComplete="off"
						/>
					</div>
					<div
						className="max-h-72 overflow-y-auto rounded-md border"
						aria-live="polite"
						aria-busy={query.isFetching}
					>
						{query.isPending ? (
							<p className="text-muted-foreground flex items-center gap-2 px-3 py-6 text-sm">
								<Spinner />
								Looking up students
							</p>
						) : query.isError ? (
							<p className="text-destructive px-3 py-6 text-sm">{errorMessage(query.error)}</p>
						) : hits.length === 0 ? (
							<p className="text-muted-foreground px-3 py-6 text-sm">
								{debounced
									? "No active students match that search, or they are already in the group."
									: "Everyone active is already in this group."}
							</p>
						) : (
							<fieldset className="divide-y">
								<legend className="sr-only">Students to add</legend>
								{hits.map((s) => (
									<label
										key={s.id}
										htmlFor={`${listId}-${s.id}`}
										className="hover:bg-muted/60 flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm"
									>
										<Checkbox
											id={`${listId}-${s.id}`}
											checked={selected.has(s.id)}
											onCheckedChange={(next) => {
												const copy = new Map(selected);
												if (next) copy.set(s.id, s);
												else copy.delete(s.id);
												setSelected(copy);
											}}
										/>
										<span className="min-w-0 flex-1 truncate">{s.name}</span>
										<span className="text-muted-foreground tabular text-xs">{s.code}</span>
									</label>
								))}
							</fieldset>
						)}
					</div>
					{query.data && query.data.total > query.data.items.length ? (
						<p className="text-muted-foreground text-xs">
							Showing the first 50 matches. Search to narrow it down.
						</p>
					) : null}
					{failure ? <FormAlert>{failure}</FormAlert> : null}
					<DialogFooter>
						<Button variant="ghost" onClick={() => close(false)} disabled={pending}>
							Cancel
						</Button>
						<Button
							disabled={selected.size === 0 || pending}
							onClick={async () => {
								setPending(true);
								setFailure(null);
								try {
									const result = await api<{ added: number }>(`/groups/${groupId}/members`, {
										method: "POST",
										json: { studentIds: [...selected.keys()] },
									});
									toast.success(
										`Added ${result.added} student${result.added === 1 ? "" : "s"} to ${groupName}.`,
									);
									close(false);
									router.refresh();
								} catch (caught) {
									setFailure(errorMessage(caught));
								} finally {
									setPending(false);
								}
							}}
						>
							{pending ? <Spinner /> : null}
							{selected.size
								? `Add ${selected.size} student${selected.size === 1 ? "" : "s"}`
								: "Add students"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

export function AddScheduleDialog({ groupId, groupName }: { groupId: string; groupName: string }) {
	const router = useRouter();
	const { timezone } = useOrg();
	const canWrite = useCan("sessions.write");
	const today = localDateKey(new Date(), timezone);
	const empty = {
		title: "",
		weekdays: [] as number[],
		startTime: "",
		duration: 60,
		startDate: today,
		endDate: "",
	};
	const [open, setOpen] = useState(false);
	const [values, setValues] = useState(empty);
	const [errors, setErrors] = useState<Partial<Record<keyof typeof empty, string>>>({});
	const [failure, setFailure] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const ids = { title: useId(), time: useId(), duration: useId(), start: useId(), end: useId() };

	if (!canWrite) return null;

	function close(next: boolean) {
		if (!next) {
			setValues(empty);
			setErrors({});
			setFailure(null);
		}
		setOpen(next);
	}

	function validate() {
		const next: typeof errors = {};
		if (!values.weekdays.length) next.weekdays = "Choose at least one day.";
		if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.startTime)) next.startTime = "Choose a start time.";
		if (!Number.isInteger(values.duration) || values.duration < 10 || values.duration > 720)
			next.duration = "Use between 10 and 720 minutes.";
		if (!values.startDate) next.startDate = "Choose the first date.";
		if (values.endDate && values.endDate < values.startDate)
			next.endDate = "The end date must be after the start date.";
		setErrors(next);
		return Object.keys(next).length === 0;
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
						onSubmit={async (event) => {
							event.preventDefault();
							if (!validate()) return;
							setPending(true);
							setFailure(null);
							try {
								const created = await api<{ sessionsCreated: number }>("/schedules", {
									method: "POST",
									json: {
										groupId,
										title: values.title.trim() || undefined,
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
							} finally {
								setPending(false);
							}
						}}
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
							<Input
								id={ids.title}
								value={values.title}
								maxLength={120}
								onChange={(e) => setValues({ ...values, title: e.target.value })}
							/>
						</FieldShell>
						<FieldShell label="Days" error={errors.weekdays}>
							<WeekdayPicker
								value={values.weekdays}
								onChange={(weekdays) => setValues({ ...values, weekdays })}
							/>
						</FieldShell>
						<div className="grid gap-4 sm:grid-cols-2">
							<FieldShell label="Start time" htmlFor={ids.time} error={errors.startTime}>
								<Input
									id={ids.time}
									type="time"
									value={values.startTime}
									onChange={(e) => setValues({ ...values, startTime: e.target.value })}
									aria-invalid={errors.startTime ? true : undefined}
									className="tabular"
								/>
							</FieldShell>
							<FieldShell label="Length" htmlFor={ids.duration} error={errors.duration}>
								<MinutesInput
									id={ids.duration}
									value={values.duration}
									min={10}
									max={720}
									onChange={(duration) => setValues({ ...values, duration })}
								/>
							</FieldShell>
							<FieldShell label="First date" htmlFor={ids.start} error={errors.startDate}>
								<Input
									id={ids.start}
									type="date"
									value={values.startDate}
									onChange={(e) => setValues({ ...values, startDate: e.target.value })}
									className="tabular"
								/>
							</FieldShell>
							<FieldShell
								label="Last date (optional)"
								htmlFor={ids.end}
								error={errors.endDate}
								hint="Leave blank to keep going"
							>
								<Input
									id={ids.end}
									type="date"
									value={values.endDate}
									min={values.startDate}
									onChange={(e) => setValues({ ...values, endDate: e.target.value })}
									className="tabular"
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
