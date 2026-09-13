import { Skeleton } from "@attendai/ui/components/skeleton";

export function FormSkeleton() {
	return (
		<div role="status" aria-busy="true" aria-label="Loading" className="max-w-2xl space-y-6">
			<div className="space-y-2 pb-2">
				<Skeleton className="h-4 w-20" />
				<Skeleton className="h-8 w-56" />
			</div>
			<div className="grid gap-4 sm:grid-cols-2">
				{[0, 1, 2, 3].map((i) => (
					<div key={i} className="space-y-1.5">
						<Skeleton className="h-4 w-24" />
						<Skeleton className="h-10 w-full" />
					</div>
				))}
			</div>
			<Skeleton className="h-24 w-full" />
		</div>
	);
}
