import { can } from "@attendai/shared/permissions";
import { buttonVariants } from "@attendai/ui/components/button";
import { Download } from "lucide-react";
import type { Metadata } from "next";

import { getMemberContext } from "@/server/context";

import { InfoNote, Panel, SettingsHeading } from "../_components/settings-ui";
import { AuditLog } from "./audit-log";

export const metadata: Metadata = { title: "Data export" };

const EXPORTS = [
	{
		kind: "students",
		title: "Students",
		description:
			"Every student, including archived ones, with their code, groups, consent status and attendance rate.",
	},
	{
		kind: "attendance",
		title: "Attendance",
		description:
			"Attendance records with status, check-in method and time, and whether a tutor changed them.",
	},
	{
		kind: "sessions",
		title: "Sessions",
		description: "Sessions from the last 12 months, with expected and attended counts.",
	},
	{
		kind: "audit",
		title: "Audit log",
		description: "Up to the latest 20,000 entries. No PINs, tokens or face data are ever logged.",
	},
] as const;

export default async function ExportsPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;

	if (!can(ctx.role, "data.export")) {
		return (
			<div>
				<SettingsHeading title="Data export" />
				<InfoNote>Only owners and administrators can export data or read the audit log.</InfoNote>
			</div>
		);
	}

	return (
		<div>
			<SettingsHeading
				title="Data export"
				description="Download your organisation's data as CSV files that open in Excel, Numbers or Google Sheets. Times use your organisation's time zone."
			/>
			<div className="space-y-5">
				<Panel title="Download">
					<ul className="-my-3 divide-y">
						{EXPORTS.map((item) => (
							<li key={item.kind} className="flex flex-wrap items-center justify-between gap-3 py-3">
								<div className="min-w-0 flex-1 basis-60">
									<p className="text-sm font-medium">{item.title}</p>
									<p className="text-muted-foreground text-sm">{item.description}</p>
								</div>
								<a
									href={`/api/v1/exports/${item.kind}`}
									download
									className={buttonVariants({ variant: "outline" })}
								>
									<Download className="size-4" aria-hidden />
									Download CSV
									<span className="sr-only">of {item.title.toLowerCase()}</span>
								</a>
							</li>
						))}
					</ul>
				</Panel>
				<AuditLog />
			</div>
		</div>
	);
}
