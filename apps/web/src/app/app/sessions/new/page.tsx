import type { Metadata } from "next";

import { PageHeader } from "@/components/app/page-header";
import { localDateKey } from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { listDevices } from "@/server/services/devices";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";

import { NewSessionForm } from "./new-session-form";

export const metadata: Metadata = { title: "New session" };

export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ group?: string }>;
}) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const { group } = await searchParams;
	const [groups, devices, settings] = await Promise.all([
		groupOptions(ctx),
		listDevices(ctx),
		getSettings(ctx.organizationId),
	]);
	return (
		<div className="max-w-3xl">
			<PageHeader
				title="New session"
				back={{ href: "/app/sessions", label: "Sessions" }}
				description="A one-off session happens once. A weekly timetable creates sessions eight weeks ahead and keeps adding them."
			/>
			<NewSessionForm
				groups={groups}
				devices={devices.filter((d) => d.status === "active").map((d) => ({ id: d.id, name: d.name }))}
				defaultGroupId={group && groups.some((g) => g.id === group) ? group : (groups[0]?.id ?? "")}
				today={localDateKey(new Date(), settings.timezone)}
				timezone={settings.timezone}
				lateThreshold={settings.lateThresholdMinutes}
				canCreateWithoutGroup={ctx.role !== "tutor"}
			/>
		</div>
	);
}
