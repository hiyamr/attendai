import { canOpenPage } from "@attendai/shared/permissions";

import { PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";

import { SettingsNav, type SettingsNavItem } from "./_components/settings-nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;

	const all: SettingsNavItem[] = [
		{ href: "/app/settings/profile", label: "Profile" },
		{ href: "/app/settings/account", label: "Account and security" },
		{ href: "/app/settings/organisation", label: "Organisation" },
		{ href: "/app/settings/branding", label: "Branding" },
		{ href: "/app/settings/members", label: "Members" },
		{ href: "/app/settings/attendance", label: "Attendance rules" },
		{ href: "/app/settings/email", label: "Email" },
		{ href: "/app/settings/notifications", label: "Notifications" },
		{ href: "/app/settings/appearance", label: "Appearance" },
		{ href: "/app/settings/privacy", label: "Privacy and consent" },
		{ href: "/app/settings/retention", label: "Data retention" },
		{ href: "/app/settings/exports", label: "Data export" },
	];
	// Tabs a role can't open are hidden; the pages themselves also deny access.
	const items = all.filter((item) => canOpenPage(ctx.role, item.href));

	return (
		<div>
			<PageHeader title="Settings" />
			<div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-10">
				<SettingsNav items={items} />
				<div className="max-w-3xl min-w-0 has-[[data-settings-wide]]:max-w-none">{children}</div>
			</div>
		</div>
	);
}
