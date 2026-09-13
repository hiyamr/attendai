import { can, ROLE_LABELS, type Role } from "@attendai/shared/permissions";
import { describeWeekdays } from "@attendai/shared/recurrence";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";

import { GroupSwatch } from "@/components/app/group";
import { EmptyNote, PageHeader, Section } from "@/components/app/page-header";
import { PlannerBlock } from "@/components/app/planner-block";
import { formatDate, formatDayDate, formatPercent, formatTimeRange } from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { getGroup } from "@/server/services/groups";
import { getSettings, listMembers } from "@/server/services/organisation";

import { loadOr404 } from "../../_list/server";
import {
	AddScheduleDialog,
	AddStudentsDialog,
	ArchiveGroupButton,
	EndScheduleButton,
	RemoveMemberButton,
} from "../_components/detail-controls";
import { GroupFormDialog } from "../_components/group-form-dialog";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
	const ctx = await getMemberContext();
	if (!ctx) return { title: "Group" };
	try {
		const group = await getGroup(ctx, (await params).id);
		return { title: group.name };
	} catch {
		return { title: "Group" };
	}
}

function formatLocalDate(date: string) {
	const [y, m, d] = date.split("-").map(Number);
	return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	});
}

function formatDuration(minutes: number) {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (!h) return `${m} min`;
	return m ? `${h} h ${m} min` : `${h} h`;
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const { id } = await params;
	const canWrite = can(ctx.role, "groups.write");
	const canEditMembers = can(ctx.role, "students.write");
	const [group, settings, members] = await Promise.all([
		loadOr404(getGroup(ctx, id)),
		getSettings(ctx.organizationId),
		canWrite ? listMembers(ctx) : Promise.resolve([]),
	]);
	const tz = settings.timezone;
	const archived = Boolean(group.archivedAt);
	const defaults = {
		late: settings.lateThresholdMinutes,
		opens: settings.windowOpensMinutesBefore,
		closes: settings.windowClosesMinutesAfter,
	};
	const now = new Date();
	const upcoming = group.sessions.filter((s) => s.startsAt > now && s.status === "scheduled").reverse();
	const past = group.sessions.filter((s) => !(s.startsAt > now && s.status === "scheduled"));
	const summary = group.attendance;
	const rules = [
		{
			label: "Late after",
			value: group.lateThresholdMinutes,
			fallback: defaults.late,
			unit: "minutes from the start",
		},
		{
			label: "Check-in opens",
			value: group.windowOpensMinutesBefore,
			fallback: defaults.opens,
			unit: "minutes before the start",
		},
		{
			label: "Check-in closes",
			value: group.windowClosesMinutesAfter,
			fallback: defaults.closes,
			unit: "minutes after the start",
		},
	];

	return (
		<div>
			<PageHeader
				back={{ href: "/app/groups", label: "Groups" }}
				title={
					<span className="flex items-center gap-3">
						<GroupSwatch colour={group.colour} className="size-4 rounded-[4px]" />
						{group.name}
					</span>
				}
				description={
					archived
						? `Archived on ${formatDate(group.archivedAt as Date, tz)}. History is kept, and it has no future sessions.`
						: group.description || undefined
				}
				actions={
					canWrite ? (
						<>
							{!archived ? (
								<GroupFormDialog
									members={members}
									defaults={defaults}
									group={{
										id: group.id,
										name: group.name,
										description: group.description,
										colour: group.colour,
										tutorMemberIds: group.tutors.map((t) => t.memberId),
										lateThresholdMinutes: group.lateThresholdMinutes,
										windowOpensMinutesBefore: group.windowOpensMinutesBefore,
										windowClosesMinutesAfter: group.windowClosesMinutesAfter,
									}}
								/>
							) : null}
							<ArchiveGroupButton id={group.id} name={group.name} archived={archived} />
						</>
					) : null
				}
			/>

			<div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
				<div className="min-w-0 space-y-6">
					<Section
						title={`Members (${group.members.length})`}
						actions={
							!archived ? (
								<AddStudentsDialog
									groupId={group.id}
									groupName={group.name}
									memberIds={group.members.map((m) => m.studentId)}
								/>
							) : null
						}
					>
						{group.members.length === 0 ? (
							<EmptyNote title="No members yet">
								Add students so they are expected at this group's sessions.
							</EmptyNote>
						) : (
							<Table>
								<caption className="sr-only">Members of {group.name}</caption>
								<TableHeader>
									<TableRow className="hover:bg-transparent">
										<TableHead className="text-muted-foreground pl-4">Name</TableHead>
										<TableHead className="text-muted-foreground hidden sm:table-cell">Joined</TableHead>
										<TableHead className="text-muted-foreground text-right">Attendance</TableHead>
										{canEditMembers && !archived ? (
											<TableHead className="w-12 pr-4">
												<span className="sr-only">Remove</span>
											</TableHead>
										) : null}
									</TableRow>
								</TableHeader>
								<TableBody>
									{group.members.map((m) => (
										<TableRow key={m.membershipId}>
											<TableCell className="max-w-0 py-2 pl-4 sm:max-w-none">
												<Link
													href={`/app/students/${m.studentId}` as never}
													className="block truncate font-medium underline-offset-4 hover:underline"
												>
													{m.name}
												</Link>
												<span className="text-muted-foreground tabular text-xs">{m.code}</span>
											</TableCell>
											<TableCell className="text-muted-foreground tabular hidden sm:table-cell">
												{formatDate(m.joinedAt, tz)}
											</TableCell>
											<TableCell className="tabular text-right">
												{m.attendance?.rate === null || m.attendance?.rate === undefined ? (
													<span className="text-muted-foreground">No sessions</span>
												) : (
													formatPercent(m.attendance.rate)
												)}
											</TableCell>
											{canEditMembers && !archived ? (
												<TableCell className="pr-4 text-right">
													<RemoveMemberButton
														groupId={group.id}
														groupName={group.name}
														studentId={m.studentId}
														name={m.name}
													/>
												</TableCell>
											) : null}
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}
					</Section>

					<Section
						title="Sessions"
						description="Each block fills as people check in. A dashed edge means it has not started."
						actions={
							<Link
								href={`/app/sessions?group=${group.id}` as never}
								className="text-primary text-sm underline-offset-4 hover:underline"
							>
								Planner
							</Link>
						}
					>
						{group.sessions.length === 0 ? (
							<EmptyNote title="No sessions yet">
								{archived
									? "This group never had a session."
									: "Add a weekly schedule to put sessions on the planner."}
							</EmptyNote>
						) : (
							<div className="space-y-4 p-4">
								{upcoming.length ? (
									<SessionBlocks title="Next two weeks" sessions={upcoming} colour={group.colour} tz={tz} />
								) : null}
								{past.length ? (
									<SessionBlocks title="Recent" sessions={past} colour={group.colour} tz={tz} />
								) : null}
							</div>
						)}
					</Section>
				</div>

				<div className="min-w-0 space-y-6">
					<Section title="Attendance" description="All sessions held by this group">
						<dl className="grid grid-cols-3 gap-x-4 gap-y-3 px-4 py-4">
							<Stat label="Rate" value={formatPercent(summary.rate)} />
							<Stat label="Present" value={summary.present} />
							<Stat label="Late" value={summary.late} />
							<Stat label="Absent" value={summary.absent} />
							<Stat label="Excused" value={summary.excused} />
							<Stat label="Not recorded" value={summary.notRecorded} />
						</dl>
					</Section>

					<Section
						title="Weekly schedules"
						actions={!archived ? <AddScheduleDialog groupId={group.id} groupName={group.name} /> : null}
					>
						{group.schedules.length === 0 ? (
							<EmptyNote title="No weekly schedule">
								{archived
									? "This group has no schedule."
									: "Add one to create sessions automatically. One-off sessions can be added from the planner."}
							</EmptyNote>
						) : (
							<ul className="divide-y">
								{group.schedules.map((s) => {
									const label = `${describeWeekdays(s.weekdays)} at ${s.startTime}`;
									return (
										<li key={s.id} className="flex items-start gap-3 px-4 py-3 text-sm">
											<div className={cn("min-w-0 flex-1", !s.active && "text-muted-foreground")}>
												<p className="font-medium">
													{label}
													<span className="text-muted-foreground font-normal">
														, {formatDuration(s.durationMinutes)}
													</span>
												</p>
												<p className="text-muted-foreground tabular text-xs">
													{s.title ? `${s.title} · ` : ""}
													{s.endDate
														? `${formatLocalDate(s.startDate)} to ${formatLocalDate(s.endDate)}`
														: `From ${formatLocalDate(s.startDate)}`}
													{s.deviceName ? ` · ${s.deviceName}` : ""}
													{s.timezone !== tz ? ` · ${s.timezone.replaceAll("_", " ")}` : ""}
												</p>
											</div>
											{s.active ? (
												!archived ? (
													<EndScheduleButton scheduleId={s.id} label={label} />
												) : null
											) : (
												<span className="text-muted-foreground rounded-[5px] border border-dashed px-1.5 py-0.5 text-xs">
													Ended
												</span>
											)}
										</li>
									);
								})}
							</ul>
						)}
					</Section>

					<Section title="Tutors">
						{group.tutors.length === 0 ? (
							<EmptyNote title="No tutor assigned">
								{canWrite ? "Use Edit to assign one." : "Administrators can still run its sessions."}
							</EmptyNote>
						) : (
							<ul className="divide-y">
								{group.tutors.map((t) => (
									<li key={t.memberId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
										<span className="min-w-0 flex-1">
											<span className="block truncate font-medium">{t.name}</span>
											<span className="text-muted-foreground block truncate text-xs">{t.email}</span>
										</span>
										<span className="text-muted-foreground text-xs">
											{ROLE_LABELS[t.role as Role] ?? t.role}
										</span>
									</li>
								))}
							</ul>
						)}
					</Section>

					<Section title="Attendance rules" description="Group settings override the organisation defaults">
						<dl className="divide-y text-sm">
							{rules.map((rule) => (
								<div key={rule.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
									<dt className="text-muted-foreground">{rule.label}</dt>
									<dd className="tabular text-right">
										{rule.value ?? rule.fallback} {rule.unit}
										{rule.value === null ? (
											<span className="text-muted-foreground block text-xs">Organisation default</span>
										) : null}
									</dd>
								</div>
							))}
						</dl>
					</Section>
				</div>
			</div>
		</div>
	);
}

function SessionBlocks({
	title,
	sessions,
	colour,
	tz,
}: {
	title: string;
	sessions: {
		id: string;
		title: string;
		startsAt: Date;
		endsAt: Date;
		status: "scheduled" | "active" | "completed" | "cancelled";
		attendance: { expected: number; present: number; late: number } | null;
	}[];
	colour: string;
	tz: string;
}) {
	return (
		<div>
			<h3 className="text-muted-foreground mb-2 text-xs font-medium">{title}</h3>
			<ul className="grid gap-2 sm:grid-cols-2">
				{sessions.map((s) => {
					const attended = (s.attendance?.present ?? 0) + (s.attendance?.late ?? 0);
					const expected = s.attendance?.expected ?? 0;
					return (
						<li key={s.id}>
							<PlannerBlock
								title={s.title}
								colour={colour}
								state={s.status}
								expected={expected}
								attended={attended}
								href={`/app/sessions/${s.id}` as never}
								className="w-full"
								meta={
									<>
										{formatDayDate(s.startsAt, tz)}, {formatTimeRange(s.startsAt, s.endsAt, tz)}
										{s.status === "cancelled"
											? " · Cancelled"
											: s.status === "scheduled"
												? s.startsAt > new Date()
													? ""
													: " · Not held"
												: ` · ${attended} of ${expected} attended`}
									</>
								}
							/>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

function Stat({ label, value }: { label: string; value: number | string }) {
	return (
		<div>
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="tabular text-lg font-medium">
				{typeof value === "number" ? value.toLocaleString("en-GB") : value}
			</dd>
		</div>
	);
}
