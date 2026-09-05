"use client";

import { cn } from "@attendai/ui/lib/utils";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type SettingsNavItem = { href: string; label: string };

export function SettingsNav({ items }: { items: SettingsNavItem[] }) {
	const pathname = usePathname();
	return (
		<nav aria-label="Settings sections" className="-mx-4 md:mx-0">
			<ul className="flex gap-1 overflow-x-auto border-b px-4 md:flex-col md:gap-0.5 md:overflow-visible md:border-b-0 md:px-0">
				{items.map((item) => {
					const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
					return (
						<li key={item.href} className="shrink-0">
							<Link
								href={item.href as never}
								aria-current={active ? "page" : undefined}
								className={cn(
									"focus-visible:ring-ring relative flex h-10 items-center rounded-md px-3 text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 md:h-9",
									"max-md:rounded-b-none max-md:after:absolute max-md:after:inset-x-2 max-md:after:-bottom-px max-md:after:h-0.5 max-md:after:rounded-full",
									active
										? "text-foreground max-md:after:bg-primary md:bg-muted font-medium"
										: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
								)}
							>
								{item.label}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
