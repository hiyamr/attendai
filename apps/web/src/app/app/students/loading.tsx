import { FilterSkeleton, HeaderSkeleton, TableSkeleton } from "../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={3} />
			<FilterSkeleton count={3} />
			<TableSkeleton label="Loading students" rows={10} />
		</div>
	);
}
