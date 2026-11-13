import type { Metadata } from "next";

import { requirePage } from "@/server/context";
import { getMailSettings } from "@/server/services/mail-settings";

import { SettingsHeading } from "../_components/settings-ui";
import { MailSettingsForm } from "./mail-settings-form";

export const metadata: Metadata = { title: "Email" };

export default async function EmailSettingsPage() {
	const ctx = await requirePage("settings.manage");
	const settings = await getMailSettings(ctx);
	return (
		<div>
			<SettingsHeading
				title="Email"
				description="Send invitations, consent links and notifications from your organisation's own mail server and address."
			/>
			<MailSettingsForm
				initial={{
					...settings,
					lastTestAt: settings.lastTestAt?.toISOString() ?? null,
				}}
				userEmail={ctx.userEmail}
			/>
		</div>
	);
}
