import { can } from "@attendai/shared/permissions";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import { Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { GroupSwatch } from "@/components/app/group";
import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { formatDayDate, formatPercent, formatTime } from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { listGroups } from "@/server/services/groups";
import { getSettings, listMembers } from "@/server/services/organisation";

import type { RawSearchParams } from "../_list/search-params";
import { firstParams } from "../_list/search-params";
import { GroupFormDialog } from "./_components/group-form-dialog";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const archived = firstParams(await searchParams).archived === "true";
	const canWrite = can(ctx.role, "groups.write");
	const [groups, settings, members] = await Promise.all([
		listGroups(ctx, { archived }),
		getSettings(ctx.organizationId),
		canWrite ? listMembers(ctx) : Promise.resolve([]),
	]);
	const tz = settings.timezone;
	const defaults = {
		late: settings.lateThresholdMinutes,
		opens: settings.windowOpensMinutesBefore,
		closes: settings.windowClosesMinutesAfter,
	};

	return (
		<div>
			<PageHeader
				title="Groups"
				description={
					ctx.role === "tutor"
						? "The groups you are assigned to teach."
						: "Classes and cohorts. Each has its members, tutors and weekly schedule."
				}
				actions={canWrite ? <GroupFormDialog members={members} defaults={defaults} /> : null}
			/>

			<nav aria-label="Group status" className="mb-3 flex gap-1">
				{[
					{ label: "Active", href: "/app/groups", current: !archived },
					{ label: "Archived", href: "/app/groups?archived=true", current: archived },
				].map((tab) => (
					<Link
						key={tab.label}
						href={tab.href as never}
						aria-current={tab.current ? "page" : undefined}
						className={cn(
							"focus-visible:ring-ring inline-flex h-8 items-center rounded-md border px-3 text-sm outline-none focus-visible:ring-2",
							tab.current
								? "border-border-strong bg-surface font-medium"
								: "text-muted-foreground hover:text-foreground border-transparent",
						)}
					>
						{tab.label}
					</Link>
				))}
			</nav>

			<div className="bg-surface rounded-lg border">
				{groups.length === 0 ? (
					archived ? (
						<EmptyNote title="No archived groups">
							Groups you archive keep their history and appear here.
						</EmptyNote>
					) : (
						<EmptyNote title="No groups yet" icon={Users}>
							{canWrite
								? "Create a group for each class or cohort, then add students and a weekly schedule."
								: "You have not been assigned to a group yet. Ask an administrator to add you as a tutor."}
						</EmptyNote>
					)
				) : (
					<Table>
						<caption className="sr-only">{archived ? "Archived groups" : "Active groups"}</caption>
						<TableHeader>
							<TableRow className="hover:bg-transparent">
								<TableHead className="text-muted-foreground pl-4">Group</TableHead>
								<TableHead className="text-muted-foreground text-right">Members</TableHead>
								<TableHead className="text-muted-foreground hidden md:table-cell">Tutors</TableHead>
								<TableHead className="text-muted-foreground hidden sm:table-cell">Next session</TableHead>
								<TableHead className="text-muted-foreground pr-4 text-right">
									<span className="hidden sm:inline">Attendance, 90 days</span>
									<span className="sm:hidden">90 days</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{groups.map((g) => (
								<TableRow key={g.id}>
									<TableCell className="max-w-0 py-2.5 pl-4 sm:max-w-none">
										<span className="flex items-center gap-2.5">
											<GroupSwatch colour={g.colour} className="size-3" />
											<span className="min-w-0">
												<Link
													href={`/app/groups/${g.id}` as never}
													className="block truncate font-medium underline-offset-4 hover:underline"
												>
													{g.name}
												</Link>
												{g.description ? (
													<span className="text-muted-foreground block max-w-md truncate text-xs">
														{g.description}
													</span>
												) : null}
											</span>
										</span>
									</TableCell>
									<TableCell className="tabular text-right">{g.members}</TableCell>
									<TableCell className="text-muted-foreground hidden max-w-56 truncate md:table-cell">
										{g.tutors.length ? g.tutors.join(", ") : "No tutor"}
									</TableCell>
									<TableCell className="text-muted-foreground tabular hidden sm:table-cell">
										{g.nextSession
											? `${formatDayDate(g.nextSession, tz)}, ${formatTime(g.nextSession, tz)}`
											: "Nothing scheduled"}
									</TableCell>
									<TableCell className="tabular pr-4 text-right">
										{g.attendance?.rate === null || g.attendance?.rate === undefined ? (
											<span className="text-muted-foreground">No sessions</span>
										) : (
											formatPercent(g.attendance.rate)
										)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</div>
		</div>
	);
}
