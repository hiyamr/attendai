import type { Metadata } from "next";

import { AutoRefresh } from "@/components/app/auto-refresh";
import { requirePage } from "@/server/context";
import { listDevices } from "@/server/services/devices";
import { getSettings } from "@/server/services/organisation";
import { getSessionDetail } from "@/server/services/sessions";

import { loadOr404 } from "../../_list/server";

import { SessionView } from "./session-view";

export const metadata: Metadata = { title: "Session" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
	const ctx = await requirePage("sessions.read");
	const { id } = await params;
	const session = await loadOr404(getSessionDetail(ctx, id));
	const [settings, devices] = await Promise.all([getSettings(ctx.organizationId), listDevices(ctx)]);

	return (
		<>
			<AutoRefresh enabled={session.status === "active"} intervalMs={10_000} />
			<SessionView
				timezone={settings.timezone}
				devices={devices.filter((d) => d.status === "active").map((d) => ({ id: d.id, name: d.name }))}
				session={{
					id: session.id,
					title: session.title,
					status: session.status,
					startsAt: session.startsAt.toISOString(),
					endsAt: session.endsAt.toISOString(),
					lateAfter: session.lateAfter.toISOString(),
					lateThresholdMinutes: session.lateThresholdMinutes,
					windowOpensAt: session.windowOpensAt.toISOString(),
					windowClosesAt: session.windowClosesAt.toISOString(),
					notes: session.notes,
					cancelReason: session.cancelReason,
					scheduleId: session.scheduleId,
					group: session.group,
					device: session.device,
					attendees: session.attendees.map((a) => ({
						studentId: a.studentId,
						code: a.code,
						name: a.name,
						archived: Boolean(a.archivedAt),
						source: a.source,
						recordId: a.recordId,
						status: a.status,
						method: a.method,
						checkedInAt: a.checkedInAt?.toISOString() ?? null,
						manuallyOverridden: a.manuallyOverridden ?? false,
						updatedByName: a.updatedByName,
					})),
				}}
			/>
		</>
	);
}
