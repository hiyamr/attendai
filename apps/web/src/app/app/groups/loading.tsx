import { Skeleton } from "@attendai/ui/components/skeleton";

import { HeaderSkeleton, TableSkeleton } from "../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={1} />
			<Skeleton className="mb-3 h-8 w-40" />
			<TableSkeleton label="Loading groups" rows={6} />
		</div>
	);
}
