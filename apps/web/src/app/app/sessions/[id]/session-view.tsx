"use client";

import { type AttendanceStatus, STATUS_LABELS, summariseAttendance } from "@attendai/shared/attendance";
import { Button } from "@attendai/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@attendai/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@attendai/ui/components/dropdown-menu";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Play, Search, Square, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell, MinutesInput } from "@/components/app/form-controls";
import { GroupTag } from "@/components/app/group";
import { useCan } from "@/components/app/org-context";
import { PageHeader } from "@/components/app/page-header";
import { MethodLabel, StatusPill } from "@/components/app/status";
import { api, errorMessage } from "@/lib/api";
import { formatLongDate, formatTime, formatTimeRange } from "@/lib/format";

type Attendee = {
	studentId: string;
	code: string;
	name: string;
	archived: boolean;
	source: "group" | "manual";
	recordId: string | null;
	status: AttendanceStatus | null;
	method: "face" | "pin" | "manual" | null;
	checkedInAt: string | null;
	manuallyOverridden: boolean;
	updatedByName: string | null;
};

type Session = {
	id: string;
	title: string;
	status: "scheduled" | "active" | "completed" | "cancelled";
	startsAt: string;
	endsAt: string;
	lateAfter: string;
	lateThresholdMinutes: number;
	windowOpensAt: string;
	windowClosesAt: string;
	notes: string | null;
	cancelReason: string | null;
	scheduleId: string | null;
	group: { id: string; name: string; colour: string } | null;
	device: { id: string; name: string } | null;
	attendees: Attendee[];
};

const STATUS_PHRASE = {
	scheduled: "Not started",
	active: "Running",
	completed: "Completed",
	cancelled: "Cancelled",
} as const;

const MARKS: AttendanceStatus[] = ["present", "late", "absent", "excused"];

export function SessionView({
	session,
	timezone,
	devices,
}: {
	session: Session;
	timezone: string;
	devices: { id: string; name: string }[];
}) {
	const router = useRouter();
	const canRun = useCan("sessions.run");
	const canWrite = useCan("sessions.write");
	const canCorrect = useCan("attendance.correct");
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<"all" | "waiting" | AttendanceStatus>("all");
	const [busy, setBusy] = useState<string | null>(null);
	const [correction, setCorrection] = useState<{ attendee: Attendee; status: AttendanceStatus } | null>(null);
	const [confirm, setConfirm] = useState<"end" | "cancel" | null>(null);
	const [cancelReason, setCancelReason] = useState("");
	const [editing, setEditing] = useState(false);
	const [adding, setAdding] = useState(false);

	const summary = summariseAttendance(session.attendees.map((a) => ({ status: a.status ?? "not_recorded" })));
	const attended = summary.present + summary.late;
	const finished = session.status === "completed";
	const cancelled = session.status === "cancelled";

	const visible = useMemo(() => {
		const q = query.trim().toLowerCase();
		return session.attendees.filter((a) => {
			if (q && !a.name.toLowerCase().includes(q) && !a.code.toLowerCase().includes(q)) return false;
			if (filter === "waiting") return !a.status;
			if (filter !== "all") return a.status === filter;
			return true;
		});
	}, [session.attendees, query, filter]);

	async function run(path: string, label: string, json?: unknown) {
		setBusy(path);
		try {
			await api(`/sessions/${session.id}/${path}`, { method: "POST", json });
			toast.success(label);
			router.refresh();
		} catch (caught) {
			toast.error(errorMessage(caught));
		} finally {
			setBusy(null);
		}
	}

	async function mark(attendee: Attendee, status: AttendanceStatus, reason?: string) {
		const needsReason = finished || (attendee.status !== null && attendee.status !== status);
		if (needsReason && !reason) {
			setCorrection({ attendee, status });
			return;
		}
		setBusy(attendee.studentId);
		try {
			await api(`/sessions/${session.id}/attendance`, {
				method: "POST",
				json: { studentId: attendee.studentId, status, reason },
			});
			router.refresh();
		} catch (caught) {
			toast.error(errorMessage(caught));
		} finally {
			setBusy(null);
		}
	}

	return (
		<div>
			<PageHeader
				back={{ href: "/app/sessions", label: "Sessions" }}
				title={session.title}
				description={
					<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<span className="tabular">
							{formatLongDate(session.startsAt, timezone)},{" "}
							{formatTimeRange(session.startsAt, session.endsAt, timezone)}
						</span>
						{session.group ? <GroupTag name={session.group.name} colour={session.group.colour} /> : null}
						<span
							className={cn(
								"text-xs",
								session.status === "active" ? "text-primary font-medium" : "text-muted-foreground",
							)}
						>
							{STATUS_PHRASE[session.status]}
						</span>
					</span>
				}
				actions={
					<>
						{session.status === "scheduled" && canRun ? (
							<Button onClick={() => run("start", "Session started")} disabled={busy !== null}>
								{busy === "start" ? <Spinner /> : <Play />}
								Start session
							</Button>
						) : null}
						{session.status === "active" && canRun ? (
							<Button variant="outline" onClick={() => setConfirm("end")} disabled={busy !== null}>
								<Square />
								End session
							</Button>
						) : null}
						{!cancelled && !finished && canWrite ? (
							<DropdownMenu>
								<DropdownMenuTrigger
									render={<Button variant="ghost" size="icon" aria-label="More actions" />}
								>
									<MoreHorizontal />
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end">
									<DropdownMenuItem onClick={() => setEditing(true)}>Edit session</DropdownMenuItem>
									<DropdownMenuItem onClick={() => setAdding(true)}>Add students</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuItem variant="destructive" onClick={() => setConfirm("cancel")}>
										Cancel session
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						) : null}
					</>
				}
			/>

			{cancelled ? (
				<p className="text-muted-foreground mb-5 rounded-md border border-dashed px-4 py-3 text-sm">
					This session was cancelled{session.cancelReason ? `: ${session.cancelReason}` : "."} It is left out
					of attendance figures.
				</p>
			) : null}

			<div className="bg-border mb-5 grid gap-px overflow-hidden rounded-lg border sm:grid-cols-4">
				<Figure label="Checked in" value={`${attended} of ${summary.expected}`} />
				<Figure
					label="Late"
					value={String(summary.late)}
					hint={`After ${formatTime(session.lateAfter, timezone)}`}
				/>
				<Figure
					label={finished ? "Absent" : "Not yet recorded"}
					value={String(finished ? summary.absent : summary.notRecorded)}
				/>
				<Figure
					label="Check-in window"
					value={formatTimeRange(session.windowOpensAt, session.windowClosesAt, timezone)}
					hint={session.device ? `Device: ${session.device.name}` : "Any device for this group"}
				/>
			</div>

			<section className="bg-surface rounded-lg border">
				<div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
					<h2 className="mr-auto text-[0.9375rem] font-semibold">Register</h2>
					<div className="relative">
						<Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
						<Input
							aria-label="Search students"
							placeholder="Search"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							className="h-8 w-44 pl-8"
						/>
					</div>
					<fieldset className="flex flex-wrap gap-1" aria-label="Filter register">
						{(["all", "waiting", ...MARKS] as const).map((value) => (
							<button
								key={value}
								type="button"
								aria-pressed={filter === value}
								onClick={() => setFilter(value)}
								className={cn(
									"focus-visible:ring-ring h-8 rounded-md px-2.5 text-sm outline-none focus-visible:ring-2",
									filter === value ? "bg-secondary font-medium" : "text-muted-foreground hover:bg-muted",
								)}
							>
								{value === "all" ? "All" : value === "waiting" ? "Waiting" : STATUS_LABELS[value]}
							</button>
						))}
					</fieldset>
				</div>

				{session.attendees.length === 0 ? (
					<div className="text-muted-foreground px-4 py-10 text-center text-sm">
						No students are expected at this session.
						{canWrite && !cancelled && !finished ? (
							<div className="mt-3">
								<Button size="sm" variant="outline" onClick={() => setAdding(true)}>
									<UserPlus />
									Add students
								</Button>
							</div>
						) : null}
					</div>
				) : (
					<ul className="divide-y">
						{visible.map((a) => (
							<li key={a.studentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
								<div className="min-w-0 flex-1 basis-48">
									<Link
										href={`/app/students/${a.studentId}` as never}
										className="text-sm font-medium hover:underline"
									>
										{a.name}
									</Link>
									<p className="text-muted-foreground tabular text-xs">
										{a.code}
										{a.source === "manual" ? " · added to this session" : ""}
										{a.archived ? " · archived" : ""}
									</p>
								</div>
								<div className="flex w-56 flex-col items-start gap-0.5">
									<StatusPill status={a.status} />
									<span className="text-muted-foreground text-xs">
										{a.checkedInAt ? formatTime(a.checkedInAt, timezone) : ""}
										{a.method ? (
											<span className="ml-1.5 inline-flex">
												<MethodLabel method={a.method} />
											</span>
										) : null}
										{a.manuallyOverridden && a.updatedByName ? ` · set by ${a.updatedByName}` : ""}
									</span>
								</div>
								{canCorrect && !cancelled && session.status !== "scheduled" ? (
									<fieldset className="flex gap-1" aria-label={`Mark ${a.name}`}>
										{MARKS.map((status) => (
											<button
												key={status}
												type="button"
												disabled={busy === a.studentId}
												aria-pressed={a.status === status}
												onClick={() => mark(a, status)}
												className={cn(
													"focus-visible:ring-ring h-8 rounded-md border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 disabled:opacity-50",
													a.status === status
														? {
																present: "border-present bg-present text-primary-foreground",
																late: "border-late bg-late text-white dark:text-black",
																absent: "border-absent bg-absent text-white dark:text-black",
																excused: "border-excused bg-excused text-white dark:text-black",
															}[status]
														: "border-border-strong bg-surface hover:bg-muted",
												)}
											>
												{STATUS_LABELS[status]}
											</button>
										))}
										{session.status === "active" && a.source === "manual" && !a.status && canWrite ? (
											<Button
												variant="ghost"
												size="icon-sm"
												aria-label={`Remove ${a.name} from this session`}
												onClick={async () => {
													await api(`/sessions/${session.id}/attendees/${a.studentId}`, {
														method: "DELETE",
													}).catch((e) => toast.error(errorMessage(e)));
													router.refresh();
												}}
											>
												<X />
											</Button>
										) : null}
									</fieldset>
								) : null}
							</li>
						))}
						{visible.length === 0 ? (
							<li className="text-muted-foreground px-4 py-6 text-center text-sm">
								Nobody matches this filter.
							</li>
						) : null}
					</ul>
				)}
				{session.status === "scheduled" && canRun ? (
					<p className="text-muted-foreground border-t px-4 py-3 text-xs">
						Start the session to take the register. A check-in at the kiosk during the check-in window starts
						it automatically.
					</p>
				) : null}
				{finished ? (
					<p className="text-muted-foreground border-t px-4 py-3 text-xs">
						This session has ended. Changes now count as corrections and need a reason, which is kept in the
						audit trail.
					</p>
				) : null}
			</section>

			{session.notes ? (
				<section className="bg-surface mt-5 rounded-lg border px-4 py-3">
					<h2 className="text-[0.9375rem] font-semibold">Notes</h2>
					<p className="mt-1 text-sm whitespace-pre-wrap">{session.notes}</p>
				</section>
			) : null}

			<CorrectionDialog
				correction={correction}
				onClose={() => setCorrection(null)}
				onSubmit={async (reason) => {
					if (!correction) return;
					await mark(correction.attendee, correction.status, reason);
					setCorrection(null);
				}}
			/>

			<ConfirmDialog
				open={confirm === "end"}
				onOpenChange={(open) => !open && setConfirm(null)}
				title="End this session?"
				description={`${summary.notRecorded} student${summary.notRecorded === 1 ? " has" : "s have"} not been recorded and will be marked absent. You can still correct the register afterwards.`}
				confirmLabel="End session"
				onConfirm={() => run("end", "Session ended")}
			/>
			<ConfirmDialog
				open={confirm === "cancel"}
				onOpenChange={(open) => {
					if (!open) {
						setConfirm(null);
						setCancelReason("");
					}
				}}
				title="Cancel this session?"
				description="Cancelled sessions stay on the timetable crossed out and are left out of attendance figures."
				confirmLabel="Cancel session"
				destructive
				onConfirm={() => run("cancel", "Session cancelled", { reason: cancelReason })}
			>
				<div className="space-y-1.5">
					<Label htmlFor="cancel-reason">Reason (optional)</Label>
					<Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
				</div>
			</ConfirmDialog>

			{/* Mounted only while open so each edit starts from the latest session, not the first one loaded. */}
			{editing ? (
				<EditDialog open onOpenChange={setEditing} session={session} timezone={timezone} devices={devices} />
			) : null}
			<AddStudentsDialog
				open={adding}
				onOpenChange={setAdding}
				sessionId={session.id}
				existing={session.attendees.map((a) => a.studentId)}
			/>
		</div>
	);
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
	return (
		<div className="bg-surface px-4 py-3">
			<p className="text-muted-foreground text-xs">{label}</p>
			<p className="tabular text-lg font-semibold tracking-[-0.02em]">{value}</p>
			{hint ? <p className="text-muted-foreground truncate text-xs">{hint}</p> : null}
		</div>
	);
}

function CorrectionDialog({
	correction,
	onClose,
	onSubmit,
}: {
	correction: { attendee: Attendee; status: AttendanceStatus } | null;
	onClose: () => void;
	onSubmit: (reason: string) => Promise<void>;
}) {
	const id = useId();
	const [reason, setReason] = useState("");
	const [pending, setPending] = useState(false);
	return (
		<Dialog
			open={correction !== null}
			onOpenChange={(open) => {
				if (!open) {
					setReason("");
					onClose();
				}
			}}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Correct attendance</DialogTitle>
					<DialogDescription>
						{correction
							? `Change ${correction.attendee.name} from ${STATUS_LABELS[correction.attendee.status ?? "not_recorded"].toLowerCase()} to ${STATUS_LABELS[correction.status].toLowerCase()}. Your decision will not be overwritten by later check-ins.`
							: ""}
					</DialogDescription>
				</DialogHeader>
				<form
					onSubmit={async (event) => {
						event.preventDefault();
						if (!reason.trim()) return;
						setPending(true);
						await onSubmit(reason.trim());
						setPending(false);
						setReason("");
					}}
					className="space-y-4"
				>
					<div className="space-y-1.5">
						<Label htmlFor={id}>Reason</Label>
						<Textarea
							id={id}
							value={reason}
							onChange={(e) => setReason(e.target.value)}
							placeholder="For example: arrived with a note from the bus company"
							rows={3}
							required
						/>
					</div>
					<DialogFooter>
						<Button type="button" variant="ghost" onClick={onClose}>
							Keep as it is
						</Button>
						<Button type="submit" disabled={!reason.trim() || pending}>
							{pending ? <Spinner /> : null}
							Save correction
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function EditDialog({
	open,
	onOpenChange,
	session,
	timezone,
	devices,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	session: Session;
	timezone: string;
	devices: { id: string; name: string }[];
}) {
	const router = useRouter();
	const startDate = new Date(session.startsAt).toLocaleDateString("en-CA", { timeZone: timezone });
	const [title, setTitle] = useState(session.title);
	const [date, setDate] = useState(startDate);
	const [time, setTime] = useState(formatTime(session.startsAt, timezone));
	const [duration, setDuration] = useState(
		Math.round((new Date(session.endsAt).getTime() - new Date(session.startsAt).getTime()) / 60_000),
	);
	const [late, setLate] = useState(session.lateThresholdMinutes);
	const [deviceId, setDeviceId] = useState(session.device?.id ?? "");
	const [notes, setNotes] = useState(session.notes ?? "");
	const [pending, setPending] = useState(false);
	const scheduled = session.status === "scheduled";
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Edit session</DialogTitle>
					<DialogDescription>
						{scheduled
							? "Changes apply to this session only, not the rest of its timetable."
							: "The time can't change once a session has started."}
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-4"
					onSubmit={async (event) => {
						event.preventDefault();
						setPending(true);
						try {
							await api(`/sessions/${session.id}`, {
								method: "PATCH",
								json: {
									title,
									lateThresholdMinutes: late,
									deviceId: deviceId || null,
									notes: notes || null,
									...(scheduled ? { date, startTime: time, durationMinutes: duration } : {}),
								},
							});
							toast.success("Session updated");
							onOpenChange(false);
							router.refresh();
						} catch (caught) {
							toast.error(errorMessage(caught));
						} finally {
							setPending(false);
						}
					}}
				>
					<FieldShell label="Title" htmlFor="edit-title">
						<Input id="edit-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
					</FieldShell>
					{scheduled ? (
						<div className="grid gap-4 sm:grid-cols-3">
							<FieldShell label="Date" htmlFor="edit-date">
								<Input id="edit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
							</FieldShell>
							<FieldShell label="Start" htmlFor="edit-time">
								<Input id="edit-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
							</FieldShell>
							<FieldShell label="Duration" htmlFor="edit-duration">
								<MinutesInput id="edit-duration" value={duration} onChange={setDuration} min={10} max={720} />
							</FieldShell>
						</div>
					) : null}
					<div className="grid gap-4 sm:grid-cols-2">
						<FieldShell label="Late after" htmlFor="edit-late">
							<MinutesInput id="edit-late" value={late} onChange={setLate} max={120} />
						</FieldShell>
						<FieldShell label="Device" htmlFor="edit-device">
							<select
								id="edit-device"
								value={deviceId}
								onChange={(e) => setDeviceId(e.target.value)}
								className="border-input bg-surface h-9 w-full rounded-md border px-2.5 text-sm"
							>
								<option value="">Any device for this group</option>
								{devices.map((d) => (
									<option key={d.id} value={d.id}>
										{d.name}
									</option>
								))}
							</select>
						</FieldShell>
					</div>
					<FieldShell label="Notes" htmlFor="edit-notes">
						<Textarea id="edit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
					</FieldShell>
					<DialogFooter>
						<Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
							Cancel
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? <Spinner /> : null}
							Save changes
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

type StudentOption = { id: string; name: string; code: string };

function AddStudentsDialog({
	open,
	onOpenChange,
	sessionId,
	existing,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	sessionId: string;
	existing: string[];
}) {
	const router = useRouter();
	const [q, setQ] = useState("");
	const [selected, setSelected] = useState<string[]>([]);
	const [pending, setPending] = useState(false);
	const results = useQuery({
		queryKey: ["student-search", q],
		queryFn: () =>
			api<{ items: StudentOption[] }>(`/students?pageSize=25&status=active&q=${encodeURIComponent(q)}`),
		enabled: open,
	});
	const options = (results.data?.items ?? []).filter((s) => !existing.includes(s.id));
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setSelected([]);
				onOpenChange(next);
			}}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Add students to this session</DialogTitle>
					<DialogDescription>They are added to this session only, not to the group.</DialogDescription>
				</DialogHeader>
				<Input
					placeholder="Search by name or code"
					value={q}
					onChange={(e) => setQ(e.target.value)}
					aria-label="Search students"
				/>
				<ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
					{results.isPending ? (
						<li className="text-muted-foreground px-3 py-4 text-center text-sm">Loading</li>
					) : null}
					{!results.isPending && options.length === 0 ? (
						<li className="text-muted-foreground px-3 py-4 text-center text-sm">No students found.</li>
					) : null}
					{options.map((s) => (
						<li key={s.id}>
							<label className="hover:bg-muted flex cursor-pointer items-center gap-3 px-3 py-2">
								<input
									type="checkbox"
									className="size-4 accent-[var(--primary)]"
									checked={selected.includes(s.id)}
									onChange={(e) =>
										setSelected((all) =>
											e.target.checked ? [...all, s.id] : all.filter((id) => id !== s.id),
										)
									}
								/>
								<span className="flex-1 text-sm">{s.name}</span>
								<span className="text-muted-foreground tabular text-xs">{s.code}</span>
							</label>
						</li>
					))}
				</ul>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button
						disabled={!selected.length || pending}
						onClick={async () => {
							setPending(true);
							try {
								await api(`/sessions/${sessionId}/attendees`, {
									method: "POST",
									json: { studentIds: selected },
								});
								toast.success(`${selected.length} added`);
								setSelected([]);
								onOpenChange(false);
								router.refresh();
							} catch (caught) {
								toast.error(errorMessage(caught));
							} finally {
								setPending(false);
							}
						}}
					>
						{pending ? <Spinner /> : null}
						Add {selected.length || ""}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
