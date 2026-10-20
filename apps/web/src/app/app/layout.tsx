import { redirect } from "next/navigation";

import { OrgProvider } from "@/components/app/org-context";
import { AppShell } from "@/components/app/shell";
import { SnapshotSaver } from "@/components/app/snapshot-saver";
import { SuspendedNotice } from "@/components/app/suspended-notice";
import { ThemeSync } from "@/components/app/theme-sync";
import { getMemberContext, getSession } from "@/server/context";
import { reviewQueue } from "@/server/services/attendance";
import {
	getOrganisation,
	getPreferences,
	getSettings,
	listMemberships,
} from "@/server/services/organisation";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
	const session = await getSession();
	if (!session) redirect("/sign-in");
	const ctx = await getMemberContext();
	if (!ctx) redirect("/onboarding");
	if (ctx.suspended) return <SuspendedNotice />;

	const [organisation, settings, memberships, review, preferences] = await Promise.all([
		getOrganisation(ctx.organizationId),
		getSettings(ctx.organizationId),
		listMemberships(ctx.userId),
		ctx.role === "tutor" ? Promise.resolve([]) : reviewQueue(ctx),
		getPreferences(ctx.userId),
	]);

	return (
		<OrgProvider
			value={{
				organizationId: ctx.organizationId,
				organizationName: organisation.name,
				logoDataUrl: settings.logoDataUrl,
				timezone: settings.timezone,
				role: ctx.role,
				memberId: ctx.memberId,
				userId: ctx.userId,
				userName: ctx.userName,
				userEmail: ctx.userEmail,
			}}
		>
			<AppShell memberships={memberships} reviewCount={review.length}>
				{children}
			</AppShell>
			<SnapshotSaver />
			<ThemeSync theme={preferences?.theme ?? "system"} />
		</OrgProvider>
	);
}
