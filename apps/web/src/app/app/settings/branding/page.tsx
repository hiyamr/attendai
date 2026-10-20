import { can, ROLE_LABELS } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { KIOSK_CSS_ALLOWED } from "@/server/kiosk-css";
import { getBranding } from "@/server/services/branding";
import { getOrganisation } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { BrandingForm } from "./branding-form";

export const metadata: Metadata = { title: "Branding" };

export default async function BrandingPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [branding, organisation] = await Promise.all([
		getBranding(ctx.organizationId),
		getOrganisation(ctx.organizationId),
	]);
	const canEdit = can(ctx.role, "settings.manage");

	return (
		<div>
			<SettingsHeading
				title="Branding"
				description="Your logo on the kiosk and in the sidebar here, and your colour and welcome line on the kiosk. Kiosks pick up changes at their next sync."
			/>
			{!canEdit ? (
				<ReadOnlyNote>
					You're a {ROLE_LABELS[ctx.role].toLowerCase()} here, so you can see the branding but not change it.
					An owner or administrator can.
				</ReadOnlyNote>
			) : null}
			<BrandingForm
				initial={branding}
				organisationName={organisation.name}
				canEdit={canEdit}
				allowedProperties={KIOSK_CSS_ALLOWED}
			/>
		</div>
	);
}
