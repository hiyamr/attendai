import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex min-h-svh flex-col overflow-x-clip">
			<a
				href="#main"
				className="bg-primary text-primary-foreground focus-visible:ring-ring fixed top-3 left-3 z-50 -translate-y-24 rounded-md px-4 py-2.5 text-sm font-medium outline-none focus-visible:translate-y-0 focus-visible:ring-2 focus-visible:ring-offset-2"
			>
				Skip to content
			</a>
			<SiteHeader />
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				{children}
			</main>
			<SiteFooter />
		</div>
	);
}
