import { hasOrganisationWideAccess } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { deliveryFor } from "@/server/services/mail-settings";
import { getPreferences } from "@/server/services/organisation";

import { InfoNote, SettingsHeading } from "../_components/settings-ui";
import { NotificationsForm } from "./notifications-form";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const prefs = await getPreferences(ctx.userId);

	return (
		<div>
			<SettingsHeading
				title="Notifications"
				description="Choose what AttendAI tells you about. These settings are yours and don't affect anyone else."
			/>
			{hasOrganisationWideAccess(ctx.role) && prefs ? (
				<NotificationsForm
					delivery={await deliveryFor(ctx.organizationId)}
					initial={{
						emailReviewQueue: prefs.emailReviewQueue,
						emailDeviceChanges: prefs.emailDeviceChanges,
						inAppReviewQueue: prefs.inAppReviewQueue,
						inAppDeviceChanges: prefs.inAppDeviceChanges,
						inAppMemberChanges: prefs.inAppMemberChanges,
					}}
				/>
			) : (
				<InfoNote>
					Notifications currently go to owners and administrators: check-ins that need review, device changes
					and changes to members. As a tutor you won't receive any, so there is nothing to set here yet.
				</InfoNote>
			)}
		</div>
	);
}
