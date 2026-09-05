"use client";

import { Button } from "@attendai/ui/components/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@attendai/ui/components/sheet";
import { cn } from "@attendai/ui/lib/utils";
import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Wordmark } from "@/components/brand";

import { SITE_NAV } from "./site-nav";
import { Container, LinkButton } from "./site-ui";

export function SiteHeader() {
	const pathname = usePathname();
	const [open, setOpen] = useState(false);

	return (
		<header className="bg-background sticky top-0 z-40 border-b">
			<Container className="flex h-16 items-center gap-4">
				<Link
					href="/"
					aria-label="AttendAI home"
					className="focus-visible:ring-ring -mx-1 rounded-md px-1 outline-none focus-visible:ring-2"
				>
					<Wordmark />
				</Link>

				<nav aria-label="Main" className="ml-4 hidden lg:block">
					<ul className="flex items-center gap-0.5">
						{SITE_NAV.map((item) => {
							const current = pathname === item.href;
							return (
								<li key={item.href}>
									<Link
										href={item.href}
										aria-current={current ? "page" : undefined}
										className={cn(
											"text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex h-9 items-center rounded-md px-3 text-sm transition-colors outline-none focus-visible:ring-2",
											current && "text-foreground",
										)}
									>
										{item.label}
									</Link>
								</li>
							);
						})}
					</ul>
				</nav>

				<div className="ml-auto hidden items-center gap-2 lg:flex">
					<LinkButton href="/sign-in" variant="ghost" size="default">
						Sign in
					</LinkButton>
					<LinkButton href="/sign-up" size="default">
						Create an account
					</LinkButton>
				</div>

				<Sheet open={open} onOpenChange={setOpen}>
					<SheetTrigger
						render={
							<Button variant="outline" size="icon-lg" className="ml-auto lg:hidden" aria-label="Open menu" />
						}
					>
						<Menu />
					</SheetTrigger>
					<SheetContent side="right" className="w-[min(20rem,88vw)] gap-0 p-0">
						<div className="flex h-16 items-center border-b px-5">
							<SheetTitle className="text-base font-semibold">Menu</SheetTitle>
						</div>
						<nav aria-label="Main" className="px-3 py-3">
							<ul className="flex flex-col">
								{SITE_NAV.map((item) => (
									<li key={item.href}>
										<Link
											href={item.href}
											onClick={() => setOpen(false)}
											aria-current={pathname === item.href ? "page" : undefined}
											className="hover:bg-muted focus-visible:ring-ring aria-[current=page]:text-primary flex h-12 items-center rounded-md px-3 text-base outline-none focus-visible:ring-2 aria-[current=page]:font-medium"
										>
											{item.label}
										</Link>
									</li>
								))}
							</ul>
						</nav>
						<div className="mt-auto flex flex-col gap-2 border-t p-5">
							<LinkButton href="/sign-up" onClick={() => setOpen(false)}>
								Create an account
							</LinkButton>
							<LinkButton href="/sign-in" variant="outline" onClick={() => setOpen(false)}>
								Sign in
							</LinkButton>
						</div>
					</SheetContent>
				</Sheet>
			</Container>
		</header>
	);
}
