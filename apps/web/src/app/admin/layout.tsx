import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { BrandMark } from "@/components/brand";
import { platformAdminState } from "@/server/platform";

import { AdminCheckForm, CloseConsole } from "./admin-actions";

export const metadata: Metadata = { title: { default: "Service admin", template: "%s · Service admin" } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
	const state = await platformAdminState();
	if (state.kind === "signed_out") redirect("/sign-in?next=/admin");
	// Not advertised: anyone without the role gets the normal "not found" page.
	if (state.kind === "not_admin") notFound();

	return (
		<div className="bg-background min-h-svh">
			<header className="bg-surface border-b">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
					<span className="flex items-center gap-2 font-semibold">
						<BrandMark className="size-6" />
						AttendAI service admin
					</span>
					{state.kind === "ok" ? (
						<nav className="flex gap-4 text-sm">
							<Link href="/admin" className="hover:text-primary">
								Organisations
							</Link>
							<Link href="/admin/activity" className="hover:text-primary">
								Activity
							</Link>
						</nav>
					) : null}
					<span className="text-muted-foreground ml-auto text-sm">{state.actor.email}</span>
					{state.kind === "ok" ? <CloseConsole /> : null}
				</div>
			</header>
			<main className="mx-auto max-w-6xl px-5 py-8">
				{state.kind === "needs_check" ? <AdminCheckForm name={state.actor.name} /> : children}
			</main>
		</div>
	);
}
