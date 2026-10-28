import { readableOn, themeCss } from "@attendai/shared/branding";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OrgProvider } from "@/components/app/org-context";
import { AppShell } from "@/components/app/shell";
import { SnapshotSaver } from "@/components/app/snapshot-saver";

import { SuspendedNotice } from "@/components/app/suspended-notice";
import { ThemeSync } from "@/components/app/theme-sync";
import { getMemberContext, getSession } from "@/server/context";
import { reviewQueue } from "@/server/services/attendance";
import { themeFromSettings } from "@/server/services/branding";
import {
	getOrganisation,
	getPreferences,
	getSettings,
	listMemberships,
} from "@/server/services/organisation";

/** The organisation's icon and name in the browser tab, ahead of AttendAI's. */
export async function generateMetadata(): Promise<Metadata> {
	const ctx = await getMemberContext();
	if (!ctx) return {};
	const [organisation, settings] = await Promise.all([
		getOrganisation(ctx.organizationId),
		getSettings(ctx.organizationId),
	]);
	const theme = themeFromSettings(settings);
	const name = theme.appName ?? organisation.name;
	return {
		title: { default: name, template: `%s · ${name}` },
		...(theme.icon ? { icons: { icon: theme.icon, apple: theme.icon } } : {}),
	};
}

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

	const theme = themeFromSettings(settings);
	const css = themeCss(theme);

	return (
		<OrgProvider
			value={{
				organizationId: ctx.organizationId,
				organizationName: organisation.name,
				brand: {
					appName: theme.appName,
					logo: theme.logo,
					logoDark: theme.logoDark,
					sidebarDark: theme.sidebar ? readableOn(theme.sidebar) === "#ffffff" : null,
				},
				timezone: settings.timezone,
				role: ctx.role,
				memberId: ctx.memberId,
				userId: ctx.userId,
				userName: ctx.userName,
				userEmail: ctx.userEmail,
			}}
		>
			{css ? <style>{css}</style> : null}
			<AppShell memberships={memberships} reviewCount={review.length}>
				{children}
			</AppShell>
			<SnapshotSaver />
			<ThemeSync theme={preferences?.theme ?? "system"} />
		</OrgProvider>
	);
}
