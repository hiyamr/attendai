import { can } from "@attendai/shared/permissions";
import { zonedInstant } from "@attendai/shared/recurrence";
import { buttonVariants } from "@attendai/ui/components/button";
import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ButtonLink } from "@/components/app/button-link";

import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";
import { attendanceHistory, historySchema } from "@/server/services/attendance";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";

import { ClearFilters, Pagination } from "../_list/controls";
import {
	addDays,
	firstParams,
	isLocalDate,
	parseLoose,
	type RawSearchParams,
	withQuery,
} from "../_list/search-params";
import { AttendanceFilters } from "./_components/filters";
import { AttendanceTable } from "./_components/table";

export const metadata: Metadata = { title: "Attendance" };

const FILTER_KEYS = ["q", "groupId", "status", "method", "from", "to"];

export default async function AttendancePage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const raw = firstParams(await searchParams);
	const settings = await getSettings(ctx.organizationId);
	const tz = settings.timezone;
	const from = isLocalDate(raw.from) ? zonedInstant(raw.from, "00:00", tz).toISOString() : undefined;
	const to = isLocalDate(raw.to) ? zonedInstant(addDays(raw.to, 1), "00:00", tz).toISOString() : undefined;
	const query = parseLoose(historySchema, {
		...(raw.q ? { q: raw.q } : {}),
		...(raw.groupId ? { groupId: raw.groupId } : {}),
		...(raw.status ? { status: raw.status } : {}),
		...(raw.method ? { method: raw.method } : {}),
		...(raw.page ? { page: raw.page } : {}),
		...(from ? { from } : {}),
		...(to ? { to } : {}),
	});
	const [history, groups] = await Promise.all([attendanceHistory(ctx, query), groupOptions(ctx)]);
	const filtered = FILTER_KEYS.some((key) => raw[key]);
	const exportHref = withQuery("/api/v1/attendance/export", {
		q: query.q,
		groupId: query.groupId,
		status: query.status,
		method: query.method,
		from: query.from,
		to: query.to,
	});

	return (
		<div>
			<PageHeader
				title="Attendance"
				description="Every expected attendee at sessions that were held. Select a row to see how its record changed."
				actions={
					<>
						{can(ctx.role, "attendance.review") ? (
							<ButtonLink variant="outline" href="/app/attendance/review">
								Review queue
							</ButtonLink>
						) : null}
						<a href={exportHref} download className={buttonVariants({ variant: "outline" })}>
							<Download />
							Export CSV
						</a>
					</>
				}
			/>
			<div className="space-y-3">
				<AttendanceFilters groups={groups} />
				<div className="bg-surface rounded-lg border">
					{history.items.length === 0 ? (
						history.total > 0 ? (
							<Pagination
								total={history.total}
								page={history.page}
								pageSize={history.pageSize}
								noun="record"
							/>
						) : filtered ? (
							<EmptyNote title="Nothing matches these filters" action={<ClearFilters keys={FILTER_KEYS} />}>
								Try a wider date range or fewer filters.
							</EmptyNote>
						) : (
							<EmptyNote
								title="No attendance yet"
								action={
									<Link
										href="/app/sessions"
										className="text-primary text-sm underline-offset-4 hover:underline"
									>
										Go to sessions
									</Link>
								}
							>
								Records appear here once a session has started and people check in.
							</EmptyNote>
						)
					) : (
						<>
							<AttendanceTable
								timezone={tz}
								rows={history.items.map((r) => ({
									...r,
									startsAt: r.startsAt.toISOString(),
									checkedInAt: r.checkedInAt ? r.checkedInAt.toISOString() : null,
								}))}
							/>
							<Pagination
								total={history.total}
								page={history.page}
								pageSize={history.pageSize}
								noun="record"
							/>
						</>
					)}
				</div>
			</div>
		</div>
	);
}
