import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { getKioskAccess } from "@/server/services/devices";

import { SettingsHeading } from "../_components/settings-ui";
import { KioskPassphraseForm, NameForm } from "./profile-forms";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const access = await getKioskAccess(ctx);

	return (
		<div>
			<SettingsHeading title="Profile" description="How you appear to other people in your organisation." />
			<div className="space-y-5">
				<NameForm name={ctx.userName} email={ctx.userEmail} />
				<KioskPassphraseForm hasPassphrase={access.hasPassphrase} staffCode={access.staffCode} />
			</div>
		</div>
	);
}
