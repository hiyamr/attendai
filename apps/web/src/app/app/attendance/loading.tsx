import { FilterSkeleton, HeaderSkeleton, TableSkeleton } from "../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={2} />
			<FilterSkeleton count={5} />
			<TableSkeleton label="Loading attendance" rows={10} />
		</div>
	);
}
