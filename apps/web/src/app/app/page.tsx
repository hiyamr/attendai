import { can } from "@attendai/shared/permissions";
import { cn } from "@attendai/ui/lib/utils";
import { AlertTriangle, CalendarPlus, MonitorSmartphone, UserPlus, Wifi, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { ButtonLink } from "@/components/app/button-link";
import { AttendanceTrendChart } from "@/components/app/charts";
import { GroupSwatch } from "@/components/app/group";
import { EmptyNote, Section } from "@/components/app/page-header";
import { SetupChecklist } from "@/components/app/setup-checklist";
import { MethodLabel, StatusPill } from "@/components/app/status";
import { TodayPlanner } from "@/components/app/today-planner";
import {
	formatLongDate,
	formatPercent,
	formatTime,
	formatTimeRange,
	localDateKey,
	relativeTime,
} from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { dashboard, setupProgress } from "@/server/services/analytics";
import { listSessions } from "@/server/services/sessions";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const now = new Date();
	const [data, progress, todaySessions] = await Promise.all([
		dashboard(ctx),
		setupProgress(ctx),
		listSessions(ctx, {
			from: new Date(now.getTime() - 24 * 3600_000).toISOString(),
			to: new Date(now.getTime() + 24 * 3600_000).toISOString(),
		}),
	]);
	const tz = data.timezone;
	const done = [
		...data.onboarding.completed,
		...(progress.hasGroup ? ["group"] : []),
		...(progress.hasStudents ? ["students"] : []),
		...(progress.hasDevice ? ["device"] : []),
		...(progress.hasSession ? ["session"] : []),
	];
	const rate = data.last30.rate;
	const previous = data.previous30.rate;
	const delta = rate !== null && previous !== null ? Math.round((rate - previous) * 1000) / 10 : null;
	const pendingSync = data.devices.reduce((sum, d) => sum + d.pendingCount, 0);
	const quarantined = data.devices.reduce((sum, d) => sum + d.quarantinedCount, 0);
	const hasActive = data.sessions.active.length > 0;

	return (
		<div className="space-y-6">
			<AutoRefresh enabled={hasActive} />
			<header className="flex flex-wrap items-end justify-between gap-4">
				<div className="space-y-1">
					<p className="text-muted-foreground text-sm">{formatLongDate(now, tz)}</p>
					<h1 className="text-2xl font-semibold tracking-[-0.025em] sm:text-[1.75rem]">
						{hasActive
							? `${data.sessions.active.length} session${data.sessions.active.length === 1 ? "" : "s"} running now`
							: data.sessions.upcoming[0]
								? `Next: ${data.sessions.upcoming[0].title}, ${dayWord(data.sessions.upcoming[0].startsAt, now, tz)} at ${formatTime(data.sessions.upcoming[0].startsAt, tz)}`
								: "Nothing running right now"}
					</h1>
				</div>
				<div className="flex flex-wrap gap-2">
					{can(ctx.role, "students.write") ? (
						<ButtonLink href="/app/students/new" variant="outline">
							<UserPlus />
							Add student
						</ButtonLink>
					) : null}
					{can(ctx.role, "sessions.write") ? (
						<ButtonLink href="/app/sessions/new" variant="outline">
							<CalendarPlus />
							New session
						</ButtonLink>
					) : null}
					<ButtonLink href="/kiosk">
						<MonitorSmartphone />
						Open kiosk
					</ButtonLink>
				</div>
			</header>

			{!data.onboarding.dismissedAt ? <SetupChecklist done={done} /> : null}

			<Section title="Today" description="Each block fills up as people check in">
				<div className="px-4 pt-3 pb-4">
					<TodayPlanner sessions={todaySessions} timezone={tz} />
				</div>
			</Section>

			{data.reviewCount > 0 ? (
				<Link
					href="/app/attendance/review"
					className="border-late/30 bg-late-soft hover:border-late/60 focus-visible:ring-ring flex items-center gap-3 rounded-lg border px-4 py-3 text-sm outline-none focus-visible:ring-2"
				>
					<AlertTriangle className="text-late size-4 shrink-0" aria-hidden />
					<span className="flex-1">
						<span className="font-medium">
							{data.reviewCount === 1
								? "1 check-in needs review."
								: `${data.reviewCount} check-ins need review.`}
						</span>{" "}
						<span className="text-muted-foreground">They could not be applied automatically.</span>
					</span>
					<span className="text-late font-medium">Review</span>
				</Link>
			) : null}

			<div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
				<div className="space-y-6">
					{hasActive ? (
						<Section title="Running now">
							<ul className="divide-y">
								{data.sessions.active.map((s) => (
									<li key={s.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
										<div className="min-w-0 flex-1">
											<Link href={`/app/sessions/${s.id}` as never} className="font-medium hover:underline">
												{s.title}
											</Link>
											<p className="text-muted-foreground tabular flex items-center gap-1.5 text-xs">
												{s.groupName ? <GroupSwatch colour={s.groupColour} /> : null}
												{s.groupName ? `${s.groupName} · ` : ""}
												{formatTimeRange(s.startsAt, s.endsAt, tz)}
											</p>
										</div>
										<div className="w-40">
											<div className="tabular flex justify-between text-xs">
												<span className="text-muted-foreground">Checked in</span>
												<span className="font-medium">
													{s.attended}/{s.expected}
												</span>
											</div>
											<div className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full">
												<div
													className="bg-present h-full rounded-full"
													style={{ width: `${s.expected ? (s.attended / s.expected) * 100 : 0}%` }}
												/>
											</div>
										</div>
										<ButtonLink size="sm" variant="outline" href={`/app/sessions/${s.id}` as never}>
											Take register
										</ButtonLink>
									</li>
								))}
							</ul>
						</Section>
					) : null}

					<Section
						title="Attendance, last 6 weeks"
						description="Share of expected attendees who turned up each week. Excused absences don't count against it."
						actions={
							<Link href="/app/reports" className="text-primary text-sm underline-offset-4 hover:underline">
								Reports
							</Link>
						}
					>
						<div className="grid gap-6 p-4 sm:grid-cols-[11rem_1fr]">
							<div className="grid grid-cols-2 gap-x-4 gap-y-3 self-start sm:grid-cols-1">
								<dl>
									<dt className="text-muted-foreground text-xs">Last 30 days</dt>
									<dd className="tabular text-[1.75rem] font-semibold tracking-[-0.03em]">
										{formatPercent(rate, 1)}
									</dd>
									{delta !== null ? (
										<dd className={cn("tabular text-xs", delta >= 0 ? "text-present" : "text-absent")}>
											{delta >= 0 ? "Up" : "Down"} {Math.abs(delta)} points on the previous 30 days
										</dd>
									) : null}
								</dl>
								<dl className="space-y-1 text-sm">
									<StatRow label="Present" value={data.last30.present} />
									<StatRow label="Late" value={data.last30.late} />
									<StatRow label="Absent" value={data.last30.absent} />
									<StatRow label="Excused" value={data.last30.excused} />
								</dl>
							</div>
							<AttendanceTrendChart data={data.trend} />
						</div>
					</Section>

					<Section title="Recent check-ins" description="Last 48 hours">
						{data.recent.length === 0 ? (
							<EmptyNote title="No check-ins yet">
								Check-ins from the kiosk and tutors appear here as they happen.
							</EmptyNote>
						) : (
							<ul className="divide-y">
								{data.recent.map((r) => (
									<li
										key={r.recordId}
										className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm"
									>
										<span className="text-muted-foreground tabular w-28 shrink-0 text-xs">
											{r.checkedInAt ? relativeTime(r.checkedInAt) : ""}
										</span>
										<Link
											href={`/app/students/${r.studentId}` as never}
											className="min-w-0 flex-1 truncate font-medium hover:underline"
										>
											{r.name}
										</Link>
										<span className="text-muted-foreground hidden min-w-0 flex-1 truncate sm:block">
											{r.sessionTitle}
										</span>
										<MethodLabel method={r.method} />
										<StatusPill status={r.status} />
									</li>
								))}
							</ul>
						)}
					</Section>
				</div>

				<div className="space-y-6">
					<Section
						title="Needs attention"
						description="Low attendance or repeated absence in the last 60 days"
					>
						{data.attention.length === 0 ? (
							<EmptyNote title="Everyone is on track">
								No student has dropped below your attendance threshold.
							</EmptyNote>
						) : (
							<ul className="divide-y">
								{data.attention.map((s) => (
									<li key={s.studentId}>
										<Link
											href={`/app/students/${s.studentId}` as never}
											className="hover:bg-muted/60 focus-visible:bg-muted flex items-center gap-3 px-4 py-2.5 outline-none"
										>
											<span className="min-w-0 flex-1">
												<span className="block truncate text-sm font-medium">{s.name}</span>
												<span className="text-muted-foreground block text-xs">
													{s.reason === "consecutive_absences"
														? `Absent from the last ${s.consecutiveAbsences} sessions`
														: `Attended ${formatPercent(s.rate)} of ${s.sessions} sessions`}
												</span>
											</span>
											<span className="text-absent tabular text-sm font-medium">{formatPercent(s.rate)}</span>
										</Link>
									</li>
								))}
							</ul>
						)}
					</Section>

					<Section
						title="Devices"
						actions={
							<Link href="/app/devices" className="text-primary text-sm underline-offset-4 hover:underline">
								Manage
							</Link>
						}
					>
						{data.devices.length === 0 ? (
							<EmptyNote title="No attendance device yet" icon={MonitorSmartphone}>
								Pair this laptop to use it as a kiosk at the door.
							</EmptyNote>
						) : (
							<ul className="divide-y">
								{data.devices.map((d) => (
									<li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
										{d.online ? (
											<Wifi className="text-present size-4" aria-hidden />
										) : (
											<WifiOff className="text-muted-foreground size-4" aria-hidden />
										)}
										<span className="min-w-0 flex-1">
											<span className="block truncate text-sm font-medium">{d.name}</span>
											<span className="text-muted-foreground block text-xs">
												{d.online
													? "Online"
													: d.lastSeenAt
														? `Last seen ${relativeTime(d.lastSeenAt)}`
														: "Never connected"}
												{d.pendingCount > 0 ? ` · ${d.pendingCount} waiting to sync` : ""}
											</span>
										</span>
									</li>
								))}
							</ul>
						)}
						{pendingSync > 0 || quarantined > 0 ? (
							<p className="text-muted-foreground border-t px-4 py-2.5 text-xs">
								{pendingSync > 0
									? `${pendingSync} check-ins are recorded on devices and will sync automatically. `
									: ""}
								{quarantined > 0
									? `${quarantined} check-ins are held on a revoked device until recovered.`
									: ""}
							</p>
						) : null}
					</Section>

					<Section title="Upcoming">
						{data.sessions.upcoming.length === 0 ? (
							<EmptyNote title="Nothing scheduled this week" />
						) : (
							<ul className="divide-y">
								{data.sessions.upcoming.map((s) => (
									<li key={s.id}>
										<Link
											href={`/app/sessions/${s.id}` as never}
											className="hover:bg-muted/60 focus-visible:bg-muted flex items-center gap-3 px-4 py-2.5 outline-none"
										>
											<GroupSwatch colour={s.groupColour} />
											<span className="min-w-0 flex-1 truncate text-sm">{s.title}</span>
											<span className="text-muted-foreground tabular text-xs">
												{new Date(s.startsAt).toLocaleDateString("en-GB", { weekday: "short", timeZone: tz })}{" "}
												{formatTime(s.startsAt, tz)}
											</span>
										</Link>
									</li>
								))}
							</ul>
						)}
					</Section>
				</div>
			</div>
		</div>
	);
}

function dayWord(value: Date | string, now: Date, timezone: string) {
	const key = localDateKey(value, timezone);
	if (key === localDateKey(now, timezone)) return "today";
	if (key === localDateKey(new Date(now.getTime() + 86_400_000), timezone)) return "tomorrow";
	return new Date(value).toLocaleDateString("en-GB", { weekday: "long", timeZone: timezone });
}

function StatRow({ label, value }: { label: string; value: number }) {
	return (
		<div className="flex justify-between gap-3">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="tabular font-medium">{value.toLocaleString("en-GB")}</dd>
		</div>
	);
}
