import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";
import { getSettings } from "@/server/services/organisation";

import { ReadOnlyNote, SettingsHeading } from "../_components/settings-ui";
import { AttendanceRulesForm } from "./attendance-form";

export const metadata: Metadata = { title: "Attendance rules" };

export default async function AttendanceRulesPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const settings = await getSettings(ctx.organizationId);
	const canEdit = can(ctx.role, "settings.manage");

	return (
		<div>
			<SettingsHeading
				title="Attendance rules"
				description="These apply across your organisation, though a group can set its own timing. Devices pick up changes at their next sync."
			/>
			{!canEdit ? (
				<ReadOnlyNote>Only owners and administrators can change attendance rules.</ReadOnlyNote>
			) : null}
			<AttendanceRulesForm
				canEdit={canEdit}
				initial={{
					lateThresholdMinutes: settings.lateThresholdMinutes,
					windowOpensMinutesBefore: settings.windowOpensMinutesBefore,
					windowClosesMinutesAfter: settings.windowClosesMinutesAfter,
					checkInFace: settings.checkInFace,
					checkInPin: settings.checkInPin,
					checkInManual: settings.checkInManual,
					biometricEnabled: settings.biometricEnabled,
					livenessEnabled: settings.livenessEnabled,
					faceThreshold: settings.faceThreshold,
					offlineGrantHours: settings.offlineGrantHours,
					attentionMinimumRate: settings.attentionMinimumRate,
					attentionConsecutiveAbsences: settings.attentionConsecutiveAbsences,
				}}
			/>
		</div>
	);
}
