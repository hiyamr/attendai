import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/app/auto-refresh";
import { getMemberContext } from "@/server/context";
import { AppError } from "@/server/http";
import { listDevices } from "@/server/services/devices";
import { getSettings } from "@/server/services/organisation";
import { getSessionDetail } from "@/server/services/sessions";

import { SessionView } from "./session-view";

export const metadata: Metadata = { title: "Session" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const { id } = await params;
	let session: Awaited<ReturnType<typeof getSessionDetail>>;
	try {
		session = await getSessionDetail(ctx, id);
	} catch (error) {
		if (error instanceof AppError && (error.code === "not_found" || error.code === "forbidden")) notFound();
		throw error;
	}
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
