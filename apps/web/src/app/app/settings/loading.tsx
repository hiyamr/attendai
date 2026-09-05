import { Skeleton } from "@attendai/ui/components/skeleton";

export default function Loading() {
	return (
		<div role="status" aria-busy="true" aria-label="Loading settings" className="space-y-5">
			<div className="space-y-2">
				<Skeleton className="h-6 w-48" />
				<Skeleton className="h-4 w-80 max-w-full" />
			</div>
			<div className="bg-surface space-y-4 rounded-lg border p-4">
				<Skeleton className="h-4 w-32" />
				<Skeleton className="h-9 w-full max-w-sm" />
				<Skeleton className="h-4 w-40" />
				<Skeleton className="h-9 w-full max-w-sm" />
			</div>
		</div>
	);
}
