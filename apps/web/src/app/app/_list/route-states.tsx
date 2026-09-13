"use client";

import { Button } from "@attendai/ui/components/button";
import { Skeleton } from "@attendai/ui/components/skeleton";
import { RotateCw } from "lucide-react";
import { useEffect } from "react";

export function RouteError({ error, retry, what }: { error: unknown; retry: () => void; what: string }) {
	useEffect(() => {
		console.error(error);
	}, [error]);
	const offline = typeof navigator !== "undefined" && !navigator.onLine;
	return (
		<div role="alert" className="bg-surface rounded-lg border px-4 py-10 sm:text-center">
			<p className="font-medium">Could not load {what}</p>
			<p className="text-muted-foreground mx-auto mt-1 max-w-md text-sm">
				{offline
					? "You appear to be offline. Reconnect, then try again."
					: "Something went wrong on our side. Try again, and if it keeps happening, reload the page."}
			</p>
			<Button variant="outline" className="mt-4" onClick={() => retry()}>
				<RotateCw />
				Try again
			</Button>
		</div>
	);
}

export function HeaderSkeleton({ actions = 2 }: { actions?: number }) {
	return (
		<div className="flex flex-wrap items-end justify-between gap-4 pb-6">
			<div className="space-y-2">
				<Skeleton className="h-8 w-48" />
				<Skeleton className="h-4 w-72 max-w-full" />
			</div>
			<div className="flex gap-2">
				{Array.from({ length: actions }, (_, i) => (
					<Skeleton key={i} className="h-9 w-28" />
				))}
			</div>
		</div>
	);
}

export function TableSkeleton({ rows = 8, label }: { rows?: number; label: string }) {
	return (
		<div className="bg-surface rounded-lg border" role="status" aria-busy="true" aria-label={label}>
			<div className="flex gap-4 border-b px-4 py-3">
				<Skeleton className="h-4 w-32" />
				<Skeleton className="hidden h-4 w-24 sm:block" />
				<Skeleton className="ml-auto h-4 w-16" />
			</div>
			<div className="divide-y">
				{Array.from({ length: rows }, (_, i) => (
					<div key={i} className="flex items-center gap-4 px-4 py-3">
						<div className="min-w-0 flex-1 space-y-1.5">
							<Skeleton className="h-4 w-40 max-w-full" />
							<Skeleton className="h-3 w-24" />
						</div>
						<Skeleton className="hidden h-6 w-24 sm:block" />
						<Skeleton className="h-4 w-12" />
					</div>
				))}
			</div>
		</div>
	);
}

export function FilterSkeleton({ count = 3 }: { count?: number }) {
	return (
		<div className="mb-3 flex flex-wrap gap-2">
			<Skeleton className="h-9 w-full sm:w-64" />
			{Array.from({ length: count }, (_, i) => (
				<Skeleton key={i} className="hidden h-9 w-36 sm:block" />
			))}
		</div>
	);
}
