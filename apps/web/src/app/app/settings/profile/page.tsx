import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { hasKioskPassphrase } from "@/server/services/devices";

import { SettingsHeading } from "../_components/settings-ui";
import { KioskPassphraseForm, NameForm } from "./profile-forms";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const passphraseSet = await hasKioskPassphrase(ctx.memberId);

	return (
		<div>
			<SettingsHeading title="Profile" description="How you appear to other people in your organisation." />
			<div className="space-y-5">
				<NameForm name={ctx.userName} email={ctx.userEmail} />
				<KioskPassphraseForm hasPassphrase={passphraseSet} />
			</div>
		</div>
	);
}
