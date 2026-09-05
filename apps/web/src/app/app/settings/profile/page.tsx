import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { hasKioskPin } from "@/server/services/devices";

import { SettingsHeading } from "../_components/settings-ui";
import { KioskPinForm, NameForm } from "./profile-forms";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const pinSet = await hasKioskPin(ctx.memberId);

	return (
		<div>
			<SettingsHeading title="Profile" description="How you appear to other people in your organisation." />
			<div className="space-y-5">
				<NameForm name={ctx.userName} email={ctx.userEmail} />
				<KioskPinForm hasPin={pinSet} />
			</div>
		</div>
	);
}
