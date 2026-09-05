import { HeaderSkeleton, TableSkeleton } from "../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={1} />
			<TableSkeleton label="Loading devices" rows={4} />
		</div>
	);
}
