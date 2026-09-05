import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { listDevices } from "@/server/services/devices";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";

import { DevicesView } from "./devices-view";

export const metadata: Metadata = { title: "Devices" };

export default async function DevicesPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [devices, groups, settings] = await Promise.all([
		listDevices(ctx),
		groupOptions(ctx),
		getSettings(ctx.organizationId),
	]);

	return (
		<DevicesView
			devices={devices}
			groups={groups}
			canManage={can(ctx.role, "devices.manage")}
			defaultOfflineHours={settings.offlineGrantHours}
			timezone={settings.timezone}
		/>
	);
}
