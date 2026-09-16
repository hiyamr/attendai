import { HeaderSkeleton, TableSkeleton } from "../../_list/route-states";

export default function Loading() {
	return (
		<div>
			<HeaderSkeleton actions={0} />
			<TableSkeleton label="Loading review queue" rows={5} />
		</div>
	);
}
