"use client";

import type { AttendanceDisplayStatus } from "@attendai/shared/attendance";
import { STATUS_LABELS } from "@attendai/shared/attendance";
import { Button } from "@attendai/ui/components/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@attendai/ui/components/sheet";
import { Skeleton } from "@attendai/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { History, UserRoundCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { MethodLabel, StatusPill } from "@/components/app/status";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatDayDate, formatTime } from "@/lib/format";

import { OUTCOME_LABELS, reasonLabel } from "./labels";

export type HistoryRow = {
	sessionId: string;
	sessionTitle: string;
	startsAt: string;
	groupName: string | null;
	studentId: string;
	studentName: string;
	studentCode: string;
	recordId: string | null;
	status: AttendanceDisplayStatus | null;
	method: "face" | "pin" | "manual" | null;
	checkedInAt: string | null;
	manuallyOverridden: boolean | null;
};

type RecordHistory = {
	record: { id: string; status: AttendanceDisplayStatus; source: string; manuallyOverridden: boolean };
	corrections: {
		id: string;
		fromStatus: AttendanceDisplayStatus | null;
		toStatus: AttendanceDisplayStatus;
		reason: string;
		createdAt: string;
		actor: string | null;
	}[];
	events: {
		eventId: string;
		method: "face" | "pin" | "manual";
		capturedAt: string;
		correctedAt: string | null;
		receivedAt: string;
		outcome: string;
		reason: string | null;
		deviceName: string;
	}[];
};

export function AttendanceTable({ rows, timezone }: { rows: HistoryRow[]; timezone: string }) {
	const [selected, setSelected] = useState<HistoryRow | null>(null);
	return (
		<>
			<Table>
				<caption className="sr-only">
					Attendance records. Rows with a history button open the record's history.
				</caption>
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className="text-muted-foreground pl-4">Student</TableHead>
						<TableHead className="text-muted-foreground hidden md:table-cell">Session</TableHead>
						<TableHead className="text-muted-foreground hidden sm:table-cell">Date</TableHead>
						<TableHead className="text-muted-foreground">Status</TableHead>
						<TableHead className="text-muted-foreground hidden lg:table-cell">Method</TableHead>
						<TableHead className="text-muted-foreground hidden lg:table-cell">Checked in</TableHead>
						<TableHead className="w-12 pr-4">
							<span className="sr-only">History</span>
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((r) => (
						<TableRow
							key={`${r.sessionId}-${r.studentId}`}
							className={cn(r.recordId && "cursor-pointer")}
							onClick={(event) => {
								if (!r.recordId) return;
								if ((event.target as HTMLElement).closest("a,button")) return;
								setSelected(r);
							}}
						>
							<TableCell className="max-w-0 py-2.5 pl-4 sm:max-w-none">
								<Link
									href={`/app/students/${r.studentId}` as never}
									className="block truncate font-medium underline-offset-4 hover:underline"
								>
									{r.studentName}
								</Link>
								<span className="text-muted-foreground tabular block truncate text-xs">
									<span className="sm:hidden">{formatDayDate(r.startsAt, timezone)} · </span>
									<span className="md:hidden">{r.sessionTitle}</span>
									<span className="hidden md:inline">{r.studentCode}</span>
								</span>
							</TableCell>
							<TableCell className="hidden max-w-64 md:table-cell">
								<Link
									href={`/app/sessions/${r.sessionId}` as never}
									className="block truncate underline-offset-4 hover:underline"
								>
									{r.sessionTitle}
								</Link>
								{r.groupName ? (
									<span className="text-muted-foreground block truncate text-xs">{r.groupName}</span>
								) : null}
							</TableCell>
							<TableCell className="text-muted-foreground tabular hidden sm:table-cell">
								{formatDayDate(r.startsAt, timezone)}, {formatTime(r.startsAt, timezone)}
							</TableCell>
							<TableCell>
								<span className="inline-flex items-center gap-1.5">
									<StatusPill status={r.status} />
									{r.manuallyOverridden ? (
										<span
											title="Tutor decision. Device check-ins never override it."
											className="text-muted-foreground"
										>
											<UserRoundCheck className="size-3.5" aria-hidden />
											<span className="sr-only">Tutor decision</span>
										</span>
									) : null}
								</span>
							</TableCell>
							<TableCell className="hidden lg:table-cell">
								<MethodLabel method={r.method} />
							</TableCell>
							<TableCell className="text-muted-foreground tabular hidden lg:table-cell">
								{r.checkedInAt ? formatTime(r.checkedInAt, timezone) : "–"}
							</TableCell>
							<TableCell className="pr-4 text-right">
								{r.recordId ? (
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={`History for ${r.studentName}, ${r.sessionTitle}`}
										onClick={() => setSelected(r)}
									>
										<History />
									</Button>
								) : null}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			<Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
				<SheetContent className="w-full overflow-y-auto sm:max-w-md">
					{selected ? <RecordPanel row={selected} timezone={timezone} /> : null}
				</SheetContent>
			</Sheet>
		</>
	);
}

function RecordPanel({ row, timezone }: { row: HistoryRow; timezone: string }) {
	const query = useQuery({
		queryKey: ["attendance-record", row.recordId],
		queryFn: () => api<RecordHistory>(`/attendance/records/${row.recordId}`),
		enabled: Boolean(row.recordId),
	});
	const data = query.data;

	return (
		<>
			<SheetHeader className="border-b pr-12">
				<SheetTitle>{row.studentName}</SheetTitle>
				<SheetDescription>
					{row.sessionTitle}, {formatDayDate(row.startsAt, timezone)} at {formatTime(row.startsAt, timezone)}
				</SheetDescription>
				<div className="flex flex-wrap items-center gap-2 pt-1">
					<StatusPill status={data?.record.status ?? row.status} />
					{(data?.record.manuallyOverridden ?? row.manuallyOverridden) ? (
						<span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
							<UserRoundCheck className="size-3.5" aria-hidden />
							Tutor decision
						</span>
					) : null}
					<Link
						href={`/app/sessions/${row.sessionId}` as never}
						className="text-primary ml-auto text-sm underline-offset-4 hover:underline"
					>
						Open session
					</Link>
				</div>
			</SheetHeader>
			<div className="space-y-6 p-4">
				{query.isPending ? (
					<div role="status" className="space-y-3" aria-busy="true" aria-label="Loading record history">
						<Skeleton className="h-4 w-32" />
						<Skeleton className="h-14 w-full" />
						<Skeleton className="h-14 w-full" />
					</div>
				) : query.isError ? (
					<div role="alert" className="space-y-2 text-sm">
						<p className="text-destructive">{errorMessage(query.error)}</p>
						<Button size="sm" variant="outline" onClick={() => query.refetch()}>
							Try again
						</Button>
					</div>
				) : data ? (
					<>
						<section>
							<h3 className="text-sm font-medium">Changes by staff</h3>
							{data.corrections.length === 0 ? (
								<p className="text-muted-foreground mt-1 text-sm">Nobody has changed this record.</p>
							) : (
								<ol className="mt-2 space-y-3">
									{data.corrections.map((c) => (
										<li key={c.id} className="rounded-md border px-3 py-2.5 text-sm">
											<p className="font-medium">
												{c.fromStatus
													? `${STATUS_LABELS[c.fromStatus]} to ${STATUS_LABELS[c.toStatus]}`
													: `Marked ${STATUS_LABELS[c.toStatus].toLowerCase()}`}
											</p>
											<p className="text-muted-foreground">{c.reason}</p>
											<p className="text-muted-foreground tabular mt-1 text-xs">
												{c.actor ?? "A former member"}, {formatDateTime(c.createdAt, timezone)}
											</p>
										</li>
									))}
								</ol>
							)}
						</section>
						<section>
							<h3 className="text-sm font-medium">Check-ins from devices</h3>
							{data.events.length === 0 ? (
								<p className="text-muted-foreground mt-1 text-sm">
									No device sent a check-in for this record.
								</p>
							) : (
								<ol className="mt-2 space-y-3">
									{data.events.map((e) => (
										<li key={e.eventId} className="rounded-md border px-3 py-2.5 text-sm">
											<p className="flex flex-wrap items-center justify-between gap-2">
												<span className="font-medium">{OUTCOME_LABELS[e.outcome] ?? e.outcome}</span>
												<MethodLabel method={e.method} />
											</p>
											{reasonLabel(e.reason) ? (
												<p className="text-muted-foreground">{reasonLabel(e.reason)}</p>
											) : null}
											<p className="text-muted-foreground tabular mt-1 text-xs">
												{e.deviceName}, captured {formatDateTime(e.correctedAt ?? e.capturedAt, timezone)},
												received {formatDateTime(e.receivedAt, timezone)}
											</p>
										</li>
									))}
								</ol>
							)}
						</section>
					</>
				) : null}
			</div>
		</>
	);
}
