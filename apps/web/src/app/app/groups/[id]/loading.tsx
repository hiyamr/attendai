import { Skeleton } from "@attendai/ui/components/skeleton";

import { HeaderSkeleton, TableSkeleton } from "../../_list/route-states";

export default function Loading() {
	return (
		<div>
			<Skeleton className="mb-4 h-4 w-20" />
			<HeaderSkeleton actions={2} />
			<div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
				<div className="space-y-6">
					<TableSkeleton label="Loading members" rows={6} />
					<Skeleton className="h-48 w-full rounded-lg" />
				</div>
				<div className="space-y-6">
					<Skeleton className="h-36 w-full rounded-lg" />
					<Skeleton className="h-32 w-full rounded-lg" />
					<Skeleton className="h-28 w-full rounded-lg" />
				</div>
			</div>
		</div>
	);
}
