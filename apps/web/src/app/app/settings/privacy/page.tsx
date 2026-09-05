import type { Metadata } from "next";
import Link from "next/link";

import { getMemberContext } from "@/server/context";
import { getSettings, privacyOverview } from "@/server/services/organisation";

import { InfoNote, Panel, SettingsHeading } from "../_components/settings-ui";

export const metadata: Metadata = { title: "Privacy and consent" };

const STORED: { where: string; items: string[] }[] = [
	{
		where: "On the server (your workspace)",
		items: [
			"Names, student codes and contact details you enter",
			"Groups, sessions and attendance records, with any corrections and the reasons given",
			"Consent records for face verification: who recorded each one and when",
			"Checks for PINs, stored as one-way hashes so the PIN itself can't be read back",
			"An audit log of changes made by members and devices",
		],
	},
	{
		where: "On each attendance device",
		items: [
			"Face templates for enrolled students who consented, encrypted with a key held in the operating system's key store",
			"PIN check data for students expected at that device's sessions, also encrypted",
			"A queue of check-ins until they are sent to your workspace",
		],
	},
	{
		where: "Not kept",
		items: [
			"Photos or video from the camera. The camera only opens while someone is checking in or being enrolled.",
			"Face data on the server. Templates never leave the device they were made on.",
		],
	},
];

export default async function PrivacyPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [overview, settings] = await Promise.all([privacyOverview(ctx), getSettings(ctx.organizationId)]);

	return (
		<div>
			<SettingsHeading
				title="Privacy and consent"
				description="What AttendAI keeps, where it keeps it, and how face verification is controlled."
			/>
			<div className="space-y-5">
				<Panel title="What is stored where">
					<div className="grid gap-5 sm:grid-cols-3">
						{STORED.map((block) => (
							<div key={block.where} className="space-y-2">
								<h4 className="text-sm font-medium">{block.where}</h4>
								<ul className="text-muted-foreground marker:text-border-strong list-disc space-y-1.5 pl-4 text-sm">
									{block.items.map((item) => (
										<li key={item}>{item}</li>
									))}
								</ul>
							</div>
						))}
					</div>
				</Panel>

				<Panel
					title="Face verification"
					description={
						settings.biometricEnabled
							? "Switched on. Only students with recorded consent can be enrolled."
							: "Switched off. Nobody can be enrolled and devices don't use face check-in."
					}
				>
					<dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
						<div>
							<dt className="text-muted-foreground text-xs">Students with consent</dt>
							<dd className="tabular text-xl font-semibold">
								{overview.consentedStudents}
								<span className="text-muted-foreground text-sm font-normal">
									{" "}
									of {overview.activeStudents}
								</span>
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">Students enrolled</dt>
							<dd className="tabular text-xl font-semibold">{overview.enrolledStudents}</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">Devices holding face data</dt>
							<dd className="tabular text-xl font-semibold">{overview.devicesWithEnrolments}</dd>
						</div>
					</dl>
					<p className="mt-4 text-sm">
						Consent is recorded per student on their profile, and withdrawing it deletes their face data from
						devices at the next sync. The switch for the whole organisation is in{" "}
						<Link
							href={"/app/settings/attendance#face" as never}
							className="text-primary font-medium underline-offset-4 hover:underline"
						>
							attendance rules
						</Link>
						.
					</p>
				</Panel>

				<InfoNote>
					Face verification in AttendAI is an experimental prototype meant for adult volunteers. If you plan
					to use it with children, or in a real deployment of any kind, carry out a data protection impact
					assessment and get legal advice first. AttendAI has not been assessed against any data protection
					law.
				</InfoNote>
			</div>
		</div>
	);
}
