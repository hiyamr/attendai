import { can, ROLE_LABELS } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { getOrganisation, getSettings, listMemberships } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { DeleteOrganisation, OrganisationForm } from "./organisation-form";

export const metadata: Metadata = { title: "Organisation" };

export default async function OrganisationPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [organisation, settings, memberships] = await Promise.all([
		getOrganisation(ctx.organizationId),
		getSettings(ctx.organizationId),
		listMemberships(ctx.userId),
	]);
	const canEdit = can(ctx.role, "organisation.update");

	return (
		<div>
			<SettingsHeading
				title="Organisation"
				description="The name and time zone everyone in your organisation shares."
			/>
			{!canEdit ? (
				<ReadOnlyNote>
					You're a {ROLE_LABELS[ctx.role].toLowerCase()} here, so you can see these settings but not change
					them. An owner or administrator can.
				</ReadOnlyNote>
			) : null}
			<div className="space-y-5">
				<OrganisationForm
					organizationId={ctx.organizationId}
					name={organisation.name}
					timezone={settings.timezone}
					canEdit={canEdit}
				/>
				{can(ctx.role, "organisation.delete") ? (
					<DeleteOrganisation
						organizationId={ctx.organizationId}
						name={organisation.name}
						otherOrganisationId={
							memberships.find((m) => m.organizationId !== ctx.organizationId)?.organizationId ?? null
						}
					/>
				) : null}
			</div>
		</div>
	);
}
