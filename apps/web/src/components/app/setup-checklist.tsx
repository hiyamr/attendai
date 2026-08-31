"use client";

import { Button } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { ButtonLink } from "@/components/app/button-link";

import { api } from "@/lib/api";

const ITEMS = [
	{ id: "preferences", label: "Set attendance rules" },
	{ id: "group", label: "Create a group" },
	{ id: "students", label: "Add students" },
	{ id: "device", label: "Connect a device" },
	{ id: "session", label: "Hold a first session" },
] as const;

export function SetupChecklist({ done }: { done: string[] }) {
	const router = useRouter();
	const remaining = ITEMS.filter((item) => !done.includes(item.id));
	if (remaining.length === 0) return null;
	return (
		<section
			aria-labelledby="setup-heading"
			className="border-border-strong bg-surface rounded-lg border border-dashed p-4 sm:p-5"
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 id="setup-heading" className="text-[0.9375rem] font-semibold">
						Finish setting up
					</h2>
					<p className="text-muted-foreground text-sm">
						{ITEMS.length - remaining.length} of {ITEMS.length} done.
					</p>
				</div>
				<div className="flex items-center gap-1">
					<ButtonLink href="/onboarding" size="sm">
						Continue setup
					</ButtonLink>
					<Button
						size="icon-sm"
						variant="ghost"
						aria-label="Hide setup checklist"
						onClick={async () => {
							await api("/organisation/onboarding", { method: "POST", json: { dismiss: true } }).catch(
								() => undefined,
							);
							router.refresh();
						}}
					>
						<X />
					</Button>
				</div>
			</div>
			<ul className="mt-4 flex flex-wrap gap-2">
				{ITEMS.map((item) => {
					const complete = done.includes(item.id);
					return (
						<li
							key={item.id}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm",
								complete
									? "border-present/30 bg-present-soft text-present"
									: "text-muted-foreground border-dashed",
							)}
						>
							{complete ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden /> : null}
							{item.label}
							<span className="sr-only">{complete ? " (done)" : " (to do)"}</span>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
