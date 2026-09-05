import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { getSettings } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { RetentionForm } from "./retention-form";

export const metadata: Metadata = { title: "Data retention" };

export default async function RetentionPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const settings = await getSettings(ctx.organizationId);
	const canEdit = can(ctx.role, "retention.manage");

	return (
		<div>
			<SettingsHeading
				title="Data retention"
				description="How long AttendAI keeps the raw check-ins sent by devices and the audit log. Attendance records themselves are kept until you delete the organisation."
			/>
			{!canEdit ? (
				<ReadOnlyNote>Only owners and administrators can change how long data is kept.</ReadOnlyNote>
			) : null}
			<RetentionForm
				canEdit={canEdit}
				initial={{
					eventRetentionDays: settings.eventRetentionDays,
					auditRetentionDays: settings.auditRetentionDays,
				}}
			/>
		</div>
	);
}
