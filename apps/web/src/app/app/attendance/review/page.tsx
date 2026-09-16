import { can } from "@attendai/shared/permissions";
import { CheckCheck, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";
import { reviewQueue } from "@/server/services/attendance";
import { getSettings } from "@/server/services/organisation";

import { ReviewList } from "../_components/review-list";

export const metadata: Metadata = { title: "Review check-ins" };

export default async function ReviewPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const allowed = can(ctx.role, "attendance.review");
	const header = (
		<PageHeader
			back={{ href: "/app/attendance", label: "Attendance" }}
			title="Review check-ins"
			description="Check-ins from devices that could not be applied automatically. Accepting one records the student as checked in. Tutor decisions are never overwritten."
		/>
	);

	if (!allowed) {
		return (
			<div>
				{header}
				<div className="bg-surface rounded-lg border">
					<EmptyNote
						title="Only administrators review check-ins"
						icon={ShieldAlert}
						action={
							<Link
								href="/app/attendance"
								className="text-primary text-sm underline-offset-4 hover:underline"
							>
								Back to attendance
							</Link>
						}
					>
						If a student's check-in is missing, record their attendance from the session page instead.
					</EmptyNote>
				</div>
			</div>
		);
	}

	const [items, settings] = await Promise.all([reviewQueue(ctx), getSettings(ctx.organizationId)]);

	return (
		<div>
			{header}
			{items.length === 0 ? (
				<div className="bg-surface rounded-lg border">
					<EmptyNote title="Nothing to review" icon={CheckCheck}>
						Check-ins that arrive outside a session's window or from a revoked device will wait here.
					</EmptyNote>
				</div>
			) : (
				<ReviewList
					timezone={settings.timezone}
					items={items.map((item) => ({
						...item,
						capturedAt: item.capturedAt.toISOString(),
						correctedAt: item.correctedAt.toISOString(),
						receivedAt: item.receivedAt.toISOString(),
						sessionStartsAt: item.sessionStartsAt.toISOString(),
					}))}
				/>
			)}
		</div>
	);
}
