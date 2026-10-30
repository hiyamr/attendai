import { can, ROLE_LABELS } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { KIOSK_CSS_ALLOWED } from "@/server/kiosk-css";
import { getTheme } from "@/server/services/branding";
import { getOrganisation } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { BrandingForm } from "./branding-form";

export const metadata: Metadata = { title: "Branding" };

export default async function BrandingPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [theme, organisation] = await Promise.all([
		getTheme(ctx.organizationId),
		getOrganisation(ctx.organizationId),
	]);
	const canEdit = can(ctx.role, "settings.manage");

	return (
		<div data-settings-wide>
			<SettingsHeading
				title="Branding"
				description="Make AttendAI look like your organisation: logos, colours, fonts and corners. It applies to this dashboard, your kiosks, consent pages and emails. Kiosks pick up changes at their next sync."
			/>
			{!canEdit ? (
				<ReadOnlyNote>
					You're a {ROLE_LABELS[ctx.role].toLowerCase()} here, so you can see the branding but not change it.
					An owner or administrator can.
				</ReadOnlyNote>
			) : null}
			<BrandingForm
				initial={theme}
				organisationName={organisation.name}
				canEdit={canEdit}
				allowedProperties={KIOSK_CSS_ALLOWED}
			/>
		</div>
	);
}
