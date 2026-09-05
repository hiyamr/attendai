import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";

import { SettingsHeading } from "../_components/settings-ui";
import { ChangePasswordForm, SessionsPanel } from "./account-security";

export const metadata: Metadata = { title: "Account and security" };

export default async function AccountPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	return (
		<div>
			<SettingsHeading
				title="Account and security"
				description="Your password and the browsers where you are signed in."
			/>
			<div className="space-y-5">
				<ChangePasswordForm />
				<SessionsPanel currentSessionId={ctx.sessionId} />
			</div>
		</div>
	);
}
