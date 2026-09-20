import { zonedInstant } from "@attendai/shared/recurrence";
import { buttonVariants } from "@attendai/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import { BarChart3, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AttendanceTrendChart, WeekdayChart } from "@/components/app/charts";
import { GroupSwatch, groupVar } from "@/components/app/group";
import { EmptyNote, PageHeader, Section } from "@/components/app/page-header";
import { formatPercent, localDateKey } from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { AppError } from "@/server/http";
import { report } from "@/server/services/analytics";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";

import { addDays, firstParams, isLocalDate, type RawSearchParams, withQuery } from "../_list/search-params";
import { ReportFilters } from "./_components/filters";

export const metadata: Metadata = { title: "Reports" };

const RANGE_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "12m": 365 };

function longDate(date: string) {
	const [y, m, d] = date.split("-").map(Number);
	return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	});
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const raw = firstParams(await searchParams);
	const [settings, groups] = await Promise.all([getSettings(ctx.organizationId), groupOptions(ctx)]);
	const tz = settings.timezone;
	const today = localDateKey(new Date(), tz);

	const custom = raw.range === "custom" && isLocalDate(raw.from) && isLocalDate(raw.to);
	const range = custom ? "custom" : raw.range && raw.range in RANGE_DAYS ? raw.range : "30d";
	const lastDay = custom ? (raw.to as string) : today;
	const firstDay = custom ? (raw.from as string) : addDays(today, 1 - (RANGE_DAYS[range] ?? 30));
	const groupId = raw.groupId && groups.some((g) => g.id === raw.groupId) ? raw.groupId : undefined;
	const query = {
		from: zonedInstant(firstDay, "00:00", tz).toISOString(),
		to: zonedInstant(addDays(lastDay, 1), "00:00", tz).toISOString(),
		groupId,
	};
	const groupName = groups.find((g) => g.id === groupId)?.name;
	const rangeLabel = `${longDate(firstDay)} to ${longDate(lastDay)}`;

	let data: Awaited<ReturnType<typeof report>> | null = null;
	let problem: string | null = null;
	try {
		data = await report(ctx, query);
	} catch (error) {
		if (error instanceof AppError && error.code === "bad_request") problem = error.message;
		else throw error;
	}

	return (
		<div data-report className="report">
			<style>{PRINT_CSS}</style>
			<PageHeader
				title="Reports"
				description={
					<>
						<span className="hidden print:inline">
							{groupName ?? "All groups"}, {rangeLabel}.{" "}
						</span>
						Excused absences don't count against the rate, late arrivals count as attended, and cancelled or
						unheld sessions are left out.
					</>
				}
				actions={
					data ? (
						<a
							href={withQuery("/api/v1/reports/export", query)}
							download
							className={cn(buttonVariants({ variant: "outline" }), "no-print")}
						>
							<Download />
							Export CSV
						</a>
					) : null
				}
			/>

			<div className="space-y-6">
				<ReportFilters range={range} from={firstDay} to={lastDay} groups={groups} />

				{problem || !data ? (
					<div className="bg-surface rounded-lg border">
						<EmptyNote title="That date range does not work">{problem}</EmptyNote>
					</div>
				) : data.overall.expected === 0 && data.sessions.held === 0 ? (
					<div className="bg-surface rounded-lg border">
						<EmptyNote title="No sessions were held in this range" icon={BarChart3}>
							Pick a longer range, or check back once sessions have started.
						</EmptyNote>
					</div>
				) : (
					<>
						<section aria-label="Summary" className="bg-surface overflow-hidden rounded-lg border">
							<p className="text-muted-foreground border-b px-4 py-2.5 text-sm">
								{groupName ?? "All groups"}, {rangeLabel}
							</p>
							<dl className="bg-border grid grid-cols-2 gap-px sm:grid-cols-4 lg:grid-cols-8">
								<Stat label="Attendance rate" value={formatPercent(data.overall.rate, 1)} />
								<Stat label="Sessions held" value={data.sessions.held} />
								<Stat label="Cancelled" value={data.sessions.cancelled} />
								<Stat
									label="Not recorded"
									value={data.sessions.unrecorded}
									hint="Past sessions never started"
								/>
								<Stat label="Present" value={data.overall.present} />
								<Stat label="Late" value={data.overall.late} />
								<Stat label="Absent" value={data.overall.absent} />
								<Stat label="Excused" value={data.overall.excused} />
							</dl>
						</section>

						<div className="grid gap-6 xl:grid-cols-2">
							<Section
								title="Attendance by week"
								description="Share of expected attendees who came each week"
							>
								<div className="p-4">
									<AttendanceTrendChart data={data.trend} height={220} />
								</div>
							</Section>
							<Section title="Absence and lateness by weekday" description="Share of expected attendees">
								<div className="p-4">
									<WeekdayChart data={data.weekdays} />
									<p className="text-muted-foreground mt-2 flex gap-4 text-xs">
										<span className="inline-flex items-center gap-1.5">
											<span aria-hidden className="bg-absent size-2.5 rounded-[3px]" />
											Absent
										</span>
										<span className="inline-flex items-center gap-1.5">
											<span aria-hidden className="bg-late size-2.5 rounded-[3px]" />
											Late
										</span>
									</p>
								</div>
							</Section>
						</div>

						{!groupId ? (
							<Section title="Groups" description="Highest attendance first">
								{data.groups.length === 0 ? (
									<EmptyNote title="No group sessions in this range" />
								) : (
									<Table>
										<caption className="sr-only">Attendance by group</caption>
										<TableHeader>
											<TableRow className="hover:bg-transparent">
												<TableHead className="text-muted-foreground pl-4">Group</TableHead>
												<TableHead className="text-muted-foreground w-[40%]">
													<span className="sr-only">Rate bar</span>
												</TableHead>
												<TableHead className="text-muted-foreground text-right">Rate</TableHead>
												<TableHead className="text-muted-foreground hidden text-right sm:table-cell">
													Late
												</TableHead>
												<TableHead className="text-muted-foreground hidden pr-4 text-right sm:table-cell">
													Absent
												</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{data.groups.map((g) => (
												<TableRow key={g.id}>
													<TableCell className="max-w-0 pl-4 sm:max-w-none">
														<span className="flex items-center gap-2">
															<GroupSwatch colour={g.colour} />
															<Link
																href={`/app/groups/${g.id}` as never}
																className="truncate underline-offset-4 hover:underline"
															>
																{g.name}
															</Link>
														</span>
													</TableCell>
													<TableCell>
														<div aria-hidden className="bg-muted h-2 overflow-hidden rounded-full">
															<div
																className="h-full rounded-full"
																style={{
																	width: `${(g.attendance?.rate ?? 0) * 100}%`,
																	background: groupVar(g.colour),
																}}
															/>
														</div>
													</TableCell>
													<TableCell className="tabular text-right font-medium">
														{formatPercent(g.attendance?.rate ?? null)}
													</TableCell>
													<TableCell className="text-muted-foreground tabular hidden text-right sm:table-cell">
														{g.attendance?.late ?? 0}
													</TableCell>
													<TableCell className="text-muted-foreground tabular hidden pr-4 text-right sm:table-cell">
														{g.attendance?.absent ?? 0}
													</TableCell>
												</TableRow>
											))}
										</TableBody>
									</Table>
								)}
							</Section>
						) : null}

						<Section title="Students" description="Lowest attendance first">
							{data.students.length === 0 ? (
								<EmptyNote title="No students were expected in this range" />
							) : (
								<Table>
									<caption className="sr-only">Attendance by student, lowest rate first</caption>
									<TableHeader>
										<TableRow className="hover:bg-transparent">
											<TableHead className="text-muted-foreground pl-4">Student</TableHead>
											<TableHead className="text-muted-foreground hidden text-right md:table-cell">
												Expected
											</TableHead>
											<TableHead className="text-muted-foreground hidden text-right sm:table-cell">
												Present
											</TableHead>
											<TableHead className="text-muted-foreground hidden text-right sm:table-cell">
												Late
											</TableHead>
											<TableHead className="text-muted-foreground hidden text-right sm:table-cell">
												Absent
											</TableHead>
											<TableHead className="text-muted-foreground hidden text-right md:table-cell">
												Excused
											</TableHead>
											<TableHead className="text-muted-foreground pr-4 text-right">Rate</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{data.students.map((s) => {
											const rate = s.attendance?.rate ?? null;
											return (
												<TableRow key={s.id}>
													<TableCell className="max-w-0 py-2 pl-4 sm:max-w-none">
														<Link
															href={`/app/students/${s.id}` as never}
															className="block truncate font-medium underline-offset-4 hover:underline"
														>
															{s.name}
														</Link>
														<span className="text-muted-foreground tabular text-xs">
															{s.code}
															{s.archivedAt ? " · Archived" : ""}
														</span>
													</TableCell>
													<TableCell className="tabular hidden text-right md:table-cell">
														{s.attendance?.expected ?? 0}
													</TableCell>
													<TableCell className="tabular hidden text-right sm:table-cell">
														{s.attendance?.present ?? 0}
													</TableCell>
													<TableCell className="tabular hidden text-right sm:table-cell">
														{s.attendance?.late ?? 0}
													</TableCell>
													<TableCell className="tabular hidden text-right sm:table-cell">
														{s.attendance?.absent ?? 0}
													</TableCell>
													<TableCell className="tabular hidden text-right md:table-cell">
														{s.attendance?.excused ?? 0}
													</TableCell>
													<TableCell
														className={
															rate !== null && rate < settings.attentionMinimumRate
																? "text-absent tabular pr-4 text-right font-medium"
																: "tabular pr-4 text-right"
														}
													>
														{formatPercent(rate)}
													</TableCell>
												</TableRow>
											);
										})}
									</TableBody>
								</Table>
							)}
						</Section>
					</>
				)}
			</div>
		</div>
	);
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
	return (
		<div className="bg-surface px-4 py-3">
			<dt className="text-muted-foreground text-xs" title={hint}>
				{label}
			</dt>
			<dd className="tabular text-lg font-semibold">
				{typeof value === "number" ? value.toLocaleString("en-GB") : value}
			</dd>
		</div>
	);
}

/** The app shell has no print styles of its own, so the report hides it while printing. */
const PRINT_CSS = `
@media print {
	@page { margin: 14mm; }
	body:has([data-report]) aside,
	body:has([data-report]) header.sticky,
	body:has([data-report]) [data-sonner-toaster] { display: none !important; }
	body:has([data-report]) main { max-width: none; padding: 0; }
	body:has([data-report]) .min-h-svh { display: block; min-height: 0; }
	.report section, .report tr { break-inside: avoid; }
	.report [data-slot="table-container"] { overflow: visible; }
	.report .hidden.sm\\:table-cell, .report .hidden.md\\:table-cell { display: table-cell !important; }
	.report a { color: inherit; text-decoration: none; }
}
`;
