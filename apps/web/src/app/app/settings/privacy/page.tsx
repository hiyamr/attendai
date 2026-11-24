import type { Metadata } from "next";
import Link from "next/link";

import { requirePage } from "@/server/context";
import { getSettings, privacyOverview } from "@/server/services/organisation";

import { InfoNote, Panel, SettingsHeading } from "../_components/settings-ui";
import { FaceSharingSwitch } from "./face-sharing-switch";

export const metadata: Metadata = { title: "Privacy and consent" };

function stored(sharing: boolean): { where: string; items: string[] }[] {
	return [
		{
			where: "On the server (your workspace)",
			items: [
				"Names, student codes and contact details you enter",
				"Groups, sessions and attendance records, with any corrections and the reasons given",
				"Consent records for face verification: who recorded each one and when",
				"Checks for PINs, stored as one-way hashes so the PIN itself can't be read back",
				...(sharing
					? [
							"Encrypted copies of shared face templates, sealed to your approved kiosks. The server doesn't hold the keys, so its stored data alone can't open them.",
						]
					: []),
				"An audit log of changes made by members and devices",
			],
		},
		{
			where: "On each attendance device",
			items: [
				sharing
					? "Face templates for consenting students it enrolled, and shared ones for students expected at its sessions, encrypted with a key held in the operating system's key store"
					: "Face templates for enrolled students who consented, encrypted with a key held in the operating system's key store",
				"PIN check data for students expected at that device's sessions, also encrypted",
				"A queue of check-ins until they are sent to your workspace",
			],
		},
		{
			where: "Not kept",
			items: [
				"Photos or video from the camera. The camera only opens while someone is checking in or being enrolled.",
				sharing
					? "Readable face data on the server. Shared templates are encrypted before they leave the kiosk."
					: "Face data on the server. Templates never leave the device they were made on.",
			],
		},
	];
}

export default async function PrivacyPage() {
	const ctx = await requirePage("settings.manage");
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
						{stored(settings.faceSharingEnabled).map((block) => (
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

				<Panel
					id="sharing"
					title="Sharing templates between kiosks"
					description={
						settings.faceSharingEnabled
							? "On. Students who agree can enrol once and check in at any kiosk you approve."
							: "Off. Each kiosk only holds the templates it enrolled itself."
					}
					footer={
						<FaceSharingSwitch enabled={settings.faceSharingEnabled} available={settings.biometricEnabled} />
					}
				>
					{settings.faceSharingEnabled ? (
						<dl className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
							<div>
								<dt className="text-muted-foreground text-xs">Students who agreed to sharing</dt>
								<dd className="tabular text-xl font-semibold">{overview.sharingStudents}</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Shared templates</dt>
								<dd className="tabular text-xl font-semibold">{overview.sharedTemplates}</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Approved kiosks</dt>
								<dd className="tabular text-xl font-semibold">{overview.approvedKiosks}</dd>
							</div>
						</dl>
					) : null}
					<ul className="text-muted-foreground marker:text-border-strong list-disc space-y-1.5 pl-4 text-sm">
						<li>
							A student is only shared if they tick the box for it on their consent link, or their signed form
							says so. Face check-in on its own doesn&apos;t include sharing.
						</li>
						<li>
							The kiosk that enrols them encrypts the template, then seals the key separately for each
							approved kiosk. Each kiosk&apos;s own key stays in its operating system&apos;s key store.
						</li>
						<li>
							AttendAI&apos;s server keeps the encrypted copy so newly approved kiosks can get it, but it
							can&apos;t read it. A kiosk only receives templates for students expected at its sessions.
						</li>
						<li>
							Withdrawing, stopping sharing or archiving the student deletes the server copy straight away,
							and kiosks delete theirs at their next sync.
						</li>
					</ul>
					<p className="mt-4 text-sm">
						Approve kiosks on the{" "}
						<Link
							href={"/app/devices" as never}
							className="text-primary font-medium underline-offset-4 hover:underline"
						>
							devices page
						</Link>
						. Check that the fingerprint shown there matches the one on the kiosk before you approve it:
						approving a kiosk is what lets it open shared templates, so this check is what stops anyone
						else&apos;s key from being added.
					</p>
					{settings.faceSharingEnabled && settings.faceSharingConfirmedAt ? (
						<p className="text-muted-foreground mt-2 text-xs">
							Impact assessment confirmed on{" "}
							{settings.faceSharingConfirmedAt.toLocaleDateString("en-GB", { dateStyle: "long" })}.
						</p>
					) : null}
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
