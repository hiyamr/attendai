import { ShieldX } from "lucide-react";

import { ButtonLink } from "@/components/app/button-link";

/** Shown when a role opens a page it isn't allowed to use. */
export default function Forbidden() {
	return (
		<div className="flex flex-col items-center gap-3 py-24 text-center">
			<ShieldX className="text-muted-foreground size-10" aria-hidden />
			<h1 className="text-2xl font-semibold tracking-[-0.02em]">Access denied</h1>
			<p className="text-muted-foreground max-w-md">
				Your role doesn&apos;t include this page. If you need it, ask an owner or administrator in your
				organisation.
			</p>
			<ButtonLink href="/app" variant="outline">
				Back to the dashboard
			</ButtonLink>
		</div>
	);
}
