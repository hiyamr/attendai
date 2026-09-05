"use client";

import { Button } from "@attendai/ui/components/button";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Skeleton } from "@attendai/ui/components/skeleton";
import { Spinner } from "@attendai/ui/components/spinner";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Cpu, User } from "lucide-react";
import { useId, useState } from "react";

import { useOrg } from "@/components/app/org-context";
import { EmptyNote } from "@/components/app/page-header";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

import { Panel } from "../_components/settings-ui";

type AuditEntry = {
	id: string;
	actorType: "user" | "device" | "system";
	actorName: string | null;
	action: string;
	entityType: string;
	entityId: string | null;
	metadata: Record<string, unknown>;
	createdAt: string;
};

const PAGE_SIZE = 50;

const ENTITY_TYPES: { value: string; label: string }[] = [
	{ value: "", label: "Everything" },
	{ value: "attendance_record", label: "Attendance" },
	{ value: "attendance_event", label: "Device check-ins" },
	{ value: "device", label: "Devices" },
	{ value: "group", label: "Groups" },
	{ value: "member", label: "Members" },
	{ value: "invitation", label: "Invitations" },
	{ value: "organisation", label: "Organisation" },
	{ value: "session", label: "Sessions" },
	{ value: "schedule", label: "Timetables" },
	{ value: "student", label: "Students" },
];

function describeAction(action: string) {
	const text = action.replace(/[._]+/g, " ").trim();
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function describeMetadata(metadata: Record<string, unknown>) {
	return Object.entries(metadata)
		.filter(([key, value]) => key !== "localId" && value !== null && value !== undefined && value !== "")
		.map(([key, value]) => {
			const label = key.replace(/([A-Z])/g, " $1").toLowerCase();
			const shown = Array.isArray(value)
				? value.join(", ")
				: typeof value === "object"
					? JSON.stringify(value)
					: String(value);
			return `${label}: ${shown}`;
		})
		.join(" · ");
}

export function AuditLog() {
	const { timezone } = useOrg();
	const filterId = useId();
	const [entityType, setEntityType] = useState("");
	const query = useInfiniteQuery({
		queryKey: ["audit", entityType],
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) => {
			const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
			if (pageParam) params.set("before", pageParam);
			if (entityType) params.set("entityType", entityType);
			return api<AuditEntry[]>(`/audit?${params}`);
		},
		getNextPageParam: (last) =>
			last.length === PAGE_SIZE
				? new Date(last[last.length - 1]?.createdAt ?? Date.now()).toISOString()
				: undefined,
	});
	const entries = query.data?.pages.flat() ?? [];

	return (
		<Panel title="Audit log" description="Changes made by members and devices, newest first.">
			<div className="mb-4 flex flex-wrap items-center gap-2">
				<Label htmlFor={filterId} className="text-sm">
					Show
				</Label>
				<NativeSelect
					id={filterId}
					value={entityType}
					onChange={(e) => setEntityType(e.target.value)}
					className="w-48"
				>
					{ENTITY_TYPES.map((type) => (
						<NativeSelectOption key={type.value} value={type.value}>
							{type.label}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</div>

			{query.isPending ? (
				<div role="status" className="space-y-3" aria-busy="true" aria-label="Loading audit log">
					{Array.from({ length: 5 }, (_, i) => (
						<Skeleton key={i} className="h-10 w-full" />
					))}
				</div>
			) : query.isError ? (
				<div role="alert" className="space-y-3">
					<p className="text-destructive text-sm">
						The audit log could not be loaded. {errorMessage(query.error)}
					</p>
					<Button variant="outline" size="sm" onClick={() => void query.refetch()}>
						Try again
					</Button>
				</div>
			) : entries.length === 0 ? (
				<EmptyNote title="Nothing logged yet">
					{entityType
						? "No entries of this kind. Try showing everything."
						: "Changes appear here as people use AttendAI."}
				</EmptyNote>
			) : (
				<>
					<ol className="-mx-4 divide-y border-y">
						{entries.map((entry) => {
							const details = describeMetadata(entry.metadata ?? {});
							const Icon = entry.actorType === "device" ? Cpu : User;
							return (
								<li
									key={entry.id}
									className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm sm:grid-cols-[9.5rem_minmax(0,1fr)]"
								>
									<time
										dateTime={entry.createdAt}
										className="text-muted-foreground tabular text-xs sm:pt-0.5 sm:text-sm"
									>
										{formatDateTime(entry.createdAt, timezone)}
									</time>
									<div className="min-w-0">
										<p>
											<span className="font-medium">{describeAction(entry.action)}</span>
											<span className="text-muted-foreground">
												{" "}
												by <Icon className="inline size-3.5 align-[-2px]" aria-label={entry.actorType} />{" "}
												{entry.actorName ??
													(entry.actorType === "system" ? "AttendAI" : "someone no longer here")}
											</span>
										</p>
										{details ? <p className="text-muted-foreground text-xs break-words">{details}</p> : null}
									</div>
								</li>
							);
						})}
					</ol>
					<div className="mt-4 flex items-center justify-between gap-3">
						<p className="text-muted-foreground tabular text-xs">
							Showing {entries.length} {entries.length === 1 ? "entry" : "entries"}
						</p>
						{query.hasNextPage ? (
							<Button
								variant="outline"
								size="sm"
								onClick={() => void query.fetchNextPage()}
								disabled={query.isFetchingNextPage}
							>
								{query.isFetchingNextPage ? <Spinner /> : null}
								Load more
							</Button>
						) : (
							<p className="text-muted-foreground text-xs">That's everything.</p>
						)}
					</div>
				</>
			)}
		</Panel>
	);
}
