import { Skeleton } from "@attendai/ui/components/skeleton";

import { HeaderSkeleton, TableSkeleton } from "../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={1} />
			<div className="space-y-6">
				<Skeleton className="h-9 w-full max-w-xl" />
				<Skeleton className="h-28 w-full rounded-lg" />
				<div className="grid gap-6 xl:grid-cols-2">
					<Skeleton className="h-72 w-full rounded-lg" />
					<Skeleton className="h-72 w-full rounded-lg" />
				</div>
				<TableSkeleton label="Loading report" rows={8} />
			</div>
		</div>
	);
}
