import Link from "next/link";

import { Wordmark } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex min-h-svh flex-col">
			<header className="flex h-16 items-center px-5 sm:px-8">
				<Link href="/" className="focus-visible:ring-ring rounded-md outline-none focus-visible:ring-2">
					<Wordmark />
				</Link>
			</header>
			<main className="flex flex-1 items-start justify-center px-5 pt-[8vh] pb-16 sm:px-8">
				<div className="w-full max-w-[25rem]">{children}</div>
			</main>
			<footer className="text-muted-foreground flex flex-wrap justify-center gap-x-5 gap-y-1 px-5 pb-6 text-xs">
				<Link href="/privacy" className="hover:text-foreground">
					Privacy and security
				</Link>
				<Link href="/faq" className="hover:text-foreground">
					Questions
				</Link>
				<Link href="/kiosk" className="hover:text-foreground">
					Attendance kiosk
				</Link>
			</footer>
		</div>
	);
}
