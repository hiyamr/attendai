import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { ENV } from "@/env.server";
import { requirePage } from "@/server/context";
import { groupOptions } from "@/server/services/groups";
import { deliveryFor } from "@/server/services/mail-settings";
import { listInvitations, listMembers } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { MembersView } from "./members-view";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage() {
	const ctx = await requirePage("members.manage");
	const canManage = can(ctx.role, "members.manage");
	const [members, invitations, groups] = await Promise.all([
		listMembers(ctx),
		canManage ? listInvitations(ctx) : Promise.resolve([]),
		groupOptions(ctx),
	]);

	return (
		<div>
			<SettingsHeading
				title="Members"
				description="People who can sign in to this organisation, and what each of them can do."
			/>
			{!canManage ? (
				<ReadOnlyNote>Only owners and administrators can invite people or change roles.</ReadOnlyNote>
			) : null}
			<MembersView
				members={members}
				invitations={invitations}
				groupNames={Object.fromEntries(groups.map((g) => [g.id, g.name]))}
				canManage={canManage}
				currentMemberId={ctx.memberId}
				viewerRole={ctx.role}
				delivery={await deliveryFor(ctx.organizationId)}
				baseUrl={ENV.BETTER_AUTH_URL}
			/>
		</div>
	);
}
