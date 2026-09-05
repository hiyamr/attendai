import Link from "next/link";

import { Wordmark } from "@/components/brand";

import { SITE_NAV } from "./site-nav";
import { Container } from "./site-ui";
import { ThemeSwitch } from "./theme-switch";

const ACCOUNT_LINKS = [
	{ href: "/sign-up", label: "Create an account" },
	{ href: "/sign-in", label: "Sign in" },
] as const;

const linkClass =
	"inline-flex min-h-9 items-center rounded-sm text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function SiteFooter() {
	return (
		<footer className="bg-surface border-t">
			<Container className="grid gap-10 py-12 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] sm:py-14">
				<div className="max-w-[22rem]">
					<Link
						href="/"
						aria-label="AttendAI home"
						className="focus-visible:ring-ring -mx-1 inline-flex rounded-md px-1 outline-none focus-visible:ring-2"
					>
						<Wordmark />
					</Link>
					<p className="text-muted-foreground mt-3 text-sm leading-6">
						Attendance registers for private tutors, tutoring centres and training providers.
					</p>
				</div>
				<nav aria-label="Site">
					<h2 className="text-sm font-medium">The product</h2>
					<ul className="mt-2">
						{SITE_NAV.map((item) => (
							<li key={item.href}>
								<Link href={item.href} className={linkClass}>
									{item.label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
				<nav aria-label="Account">
					<h2 className="text-sm font-medium">Your account</h2>
					<ul className="mt-2">
						{ACCOUNT_LINKS.map((item) => (
							<li key={item.href}>
								<Link href={item.href} className={linkClass}>
									{item.label}
								</Link>
							</li>
						))}
					</ul>
				</nav>
			</Container>
			<Container className="flex flex-col-reverse items-start justify-between gap-4 border-t py-5 sm:flex-row sm:items-center">
				<p className="text-muted-foreground text-xs">&copy; {new Date().getFullYear()} AttendAI</p>
				<ThemeSwitch />
			</Container>
		</footer>
	);
}
