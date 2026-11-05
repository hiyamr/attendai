import { can } from "@attendai/shared/permissions";
import { cn } from "@attendai/ui/lib/utils";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ButtonLink } from "@/components/app/button-link";

import { GroupSwatch } from "@/components/app/group";
import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { formatDayDate, formatTime, formatTimeRange, localDateKey } from "@/lib/format";
import { requirePage } from "@/server/context";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";
import { listSessions } from "@/server/services/sessions";

import { GroupFilter } from "./group-filter";
import { WeekPlanner } from "./week-planner";

export const metadata: Metadata = { title: "Sessions" };

const DAY = 86_400_000;

function mondayOf(dateKey: string) {
	const [y, m, d] = dateKey.split("-").map(Number);
	const utc = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1));
	const weekday = utc.getUTCDay() === 0 ? 7 : utc.getUTCDay();
	return new Date(utc.getTime() - (weekday - 1) * DAY).toISOString().slice(0, 10);
}

function shift(dateKey: string, days: number) {
	const [y, m, d] = dateKey.split("-").map(Number);
	return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}

const STATUS_TEXT = {
	scheduled: "Scheduled",
	active: "Running",
	completed: "Completed",
	cancelled: "Cancelled",
} as const;

export default async function SessionsPage({
	searchParams,
}: {
	searchParams: Promise<{ week?: string; view?: string; group?: string }>;
}) {
	const ctx = await requirePage("sessions.read");
	const params = await searchParams;
	const settings = await getSettings(ctx.organizationId);
	const tz = settings.timezone;
	const todayKey = localDateKey(new Date(), tz);
	const weekStart = mondayOf(
		/^\d{4}-\d{2}-\d{2}$/.test(params.week ?? "") ? (params.week as string) : todayKey,
	);
	const view = params.view === "list" ? "list" : "week";
	const from = new Date(`${weekStart}T00:00:00Z`).getTime() - DAY;
	const to = new Date(`${shift(weekStart, 7)}T00:00:00Z`).getTime() + DAY;
	const [rawSessions, groups] = await Promise.all([
		listSessions(ctx, {
			from: new Date(from).toISOString(),
			to: new Date(to).toISOString(),
			groupId: params.group || undefined,
		}),
		groupOptions(ctx),
	]);
	const days = Array.from({ length: 7 }, (_, i) => shift(weekStart, i));
	const sessions = rawSessions.filter((s) => days.includes(localDateKey(s.startsAt, tz)));
	const query = (week: string, v = view) => {
		const search = new URLSearchParams({ week, view: v });
		if (params.group) search.set("group", params.group);
		return `/app/sessions?${search.toString()}`;
	};
	const rangeLabel = `${formatDayDate(`${weekStart}T12:00:00Z`, "UTC")} to ${formatDayDate(`${shift(weekStart, 6)}T12:00:00Z`, "UTC")}`;

	return (
		<div>
			<PageHeader
				title="Sessions"
				description="One-off and recurring sessions. Start a session to take the register, or let the kiosk start it with the first check-in."
				actions={
					can(ctx.role, "sessions.write") ? (
						<ButtonLink href="/app/sessions/new">
							<CalendarPlus />
							New session
						</ButtonLink>
					) : null
				}
			/>
			<div className="mb-4 flex flex-wrap items-center gap-2">
				<div className="flex items-center gap-1">
					<ButtonLink
						href={query(shift(weekStart, -7)) as never}
						variant="outline"
						size="icon-sm"
						aria-label="Previous week"
					>
						<ChevronLeft />
					</ButtonLink>
					<ButtonLink href={query(todayKey) as never} variant="outline" size="sm">
						This week
					</ButtonLink>
					<ButtonLink
						href={query(shift(weekStart, 7)) as never}
						variant="outline"
						size="icon-sm"
						aria-label="Next week"
					>
						<ChevronRight />
					</ButtonLink>
				</div>
				<p className="tabular text-sm font-medium">{rangeLabel}</p>
				<div className="ml-auto flex flex-wrap items-center gap-2">
					<GroupFilter groups={groups} value={params.group ?? ""} />
					<nav className="border-border-strong inline-flex rounded-md border p-0.5" aria-label="View">
						{(["week", "list"] as const).map((v) => (
							<Link
								key={v}
								href={query(weekStart, v) as never}
								aria-current={view === v ? "page" : undefined}
								className={cn(
									"focus-visible:ring-ring rounded-[5px] px-3 py-1 text-sm outline-none focus-visible:ring-2",
									view === v ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
								)}
							>
								{v === "week" ? "Week" : "List"}
							</Link>
						))}
					</nav>
				</div>
			</div>

			{view === "week" ? (
				<WeekPlanner days={days} sessions={sessions} timezone={tz} todayKey={todayKey} />
			) : sessions.length === 0 ? (
				<div className="bg-surface rounded-lg border">
					<EmptyNote
						title="No sessions this week"
						action={
							can(ctx.role, "sessions.write") ? (
								<ButtonLink href="/app/sessions/new" size="sm" variant="outline">
									Schedule a session
								</ButtonLink>
							) : null
						}
					/>
				</div>
			) : (
				<div className="space-y-5">
					{days.map((day) => {
						const daySessions = sessions.filter((s) => localDateKey(s.startsAt, tz) === day);
						if (!daySessions.length) return null;
						return (
							<section key={day} aria-label={formatDayDate(`${day}T12:00:00Z`, "UTC")}>
								<h2
									className={cn(
										"mb-2 text-sm font-medium",
										day === todayKey ? "text-primary" : "text-muted-foreground",
									)}
								>
									{day === todayKey ? "Today, " : ""}
									{formatDayDate(`${day}T12:00:00Z`, "UTC")}
								</h2>
								<ul className="bg-surface divide-y rounded-lg border">
									{daySessions.map((s) => (
										<li key={s.id}>
											<Link
												href={`/app/sessions/${s.id}` as never}
												className="hover:bg-muted/50 focus-visible:bg-muted flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 outline-none"
											>
												<span className="tabular w-24 shrink-0 text-sm">
													{formatTimeRange(s.startsAt, s.endsAt, tz)}
												</span>
												<span className="flex min-w-0 flex-1 items-center gap-2">
													<GroupSwatch colour={s.groupColour} />
													<span
														className={cn(
															"truncate text-sm font-medium",
															s.status === "cancelled" && "line-through",
														)}
													>
														{s.title}
													</span>
												</span>
												<span className="text-muted-foreground hidden text-sm sm:block">
													{s.groupName ?? "No group"}
												</span>
												<span className="text-muted-foreground tabular w-20 text-right text-sm">
													{s.status === "scheduled"
														? `${s.expected} expected`
														: `${s.attended}/${s.expected}`}
												</span>
												<span
													className={cn(
														"w-24 text-right text-xs",
														s.status === "active" ? "text-primary font-medium" : "text-muted-foreground",
													)}
												>
													{STATUS_TEXT[s.status]}
												</span>
											</Link>
										</li>
									))}
								</ul>
							</section>
						);
					})}
				</div>
			)}
			<p className="text-muted-foreground mt-4 text-xs">
				Times are shown in {tz.replaceAll("_", " ")}. Now {formatTime(new Date(), tz)}.
			</p>
		</div>
	);
}
