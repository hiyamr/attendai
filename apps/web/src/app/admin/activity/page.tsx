import type { Metadata } from "next";
import Link from "next/link";

import { formatDateTime } from "@/lib/format";
import { requirePlatformAdminPage } from "@/server/platform";
import { platformHistory } from "@/server/services/platform-admin";

export const metadata: Metadata = { title: "Activity" };

export default async function AdminActivityPage() {
	const actor = await requirePlatformAdminPage();
	if (!actor) return null;
	const history = await platformHistory(actor);
	return (
		<div className="space-y-5">
			<div>
				<h1 className="text-2xl font-semibold tracking-[-0.02em]">Activity</h1>
				<p className="text-muted-foreground text-sm">
					Everything done in the service admin console, newest first.
				</p>
			</div>
			<ul className="bg-surface divide-y rounded-lg border text-sm">
				{history.length === 0 ? <li className="text-muted-foreground px-4 py-4">Nothing yet.</li> : null}
				{history.map((h) => (
					<li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
						<span>
							<span className="font-medium">{h.actorName}</span>{" "}
							<span className="font-mono text-xs">{h.action}</span>
							{h.organizationId ? (
								<>
									{" in "}
									<Link href={`/admin/organisations/${h.organizationId}`} className="hover:underline">
										{h.organizationName ?? h.organizationId}
									</Link>
								</>
							) : null}
						</span>
						<span className="text-muted-foreground tabular text-xs">
							{formatDateTime(h.createdAt, "Europe/London")}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}
