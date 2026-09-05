import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { getPreferences } from "@/server/services/organisation";

import { SettingsHeading } from "../_components/settings-ui";
import { ThemePicker } from "./theme-picker";

export const metadata: Metadata = { title: "Appearance" };

export default async function AppearancePage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const prefs = await getPreferences(ctx.userId);
	const theme = prefs?.theme === "light" || prefs?.theme === "dark" ? prefs.theme : "system";

	return (
		<div>
			<SettingsHeading
				title="Appearance"
				description="Your choice is saved to your account and applies straight away."
			/>
			<ThemePicker saved={theme} />
		</div>
	);
}
