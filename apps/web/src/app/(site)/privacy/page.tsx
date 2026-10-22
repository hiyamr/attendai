import type { Metadata } from "next";

import { ClosingSlot, Container, PageIntro } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: "Privacy and face verification",
	description:
		"How AttendAI's optional face verification works, where face data is kept, how consent is withdrawn, and what the feature cannot do yet.",
};

const SECTIONS: { id: string; title: string; body: React.ReactNode }[] = [
	{
		id: "what-it-is",
		title: "How face check-in works",
		body: (
			<>
				<p>
					A student taps the face button and looks at the camera. The kiosk compares them with the students
					who are expected in the session that&apos;s open, have agreed to it and are enrolled on that device.
					That is usually 10 to 30 people, and never more than 60.
				</p>
				<p>
					It only picks someone when one student matches clearly and nobody else comes close. Otherwise it
					asks for their student code and checks their face against that one student.
				</p>
				<p>
					It doesn&apos;t look for faces in a crowd or search everyone in your organisation. The camera runs
					only when a person starts a check-in or an enrolment.
				</p>
			</>
		),
	},
	{
		id: "who",
		title: "Who can use it",
		body: (
			<>
				<p>
					Adults who agree to it. The feature is off until an administrator switches it on. Staff send the
					student a link or show them a QR code, and the student reads a short notice and agrees themselves.
					Staff can't tick it for them. A signed paper form also works, and staff record its reference.
				</p>
				<p>
					Everyone else checks in with their PIN or is marked by a tutor, and so does anyone who would rather
					not use their face. Those records count exactly the same.
				</p>
			</>
		),
	},
	{
		id: "where",
		title: "Where face data is kept",
		body: (
			<>
				<p>
					Face templates are made on the attendance device and stored there, encrypted with the operating
					system&apos;s key store. They are never sent to the AttendAI server.
				</p>
				<p>The kiosk doesn&apos;t keep photos or video from the camera.</p>
			</>
		),
	},
	{
		id: "withdrawing",
		title: "Withdrawing consent",
		body: (
			<p>
				A student can withdraw at any time, on the same link they used to agree or by asking staff. Devices
				that are online delete their face data within a few minutes. A device that has been offline stops
				using face data after 24 hours without a connection, deletes it as soon as it reconnects, and deletes
				all face data if it goes a week without connecting.
			</p>
		),
	},
	{
		id: "limits",
		title: "What it can't do yet",
		body: (
			<>
				<p>
					Liveness checks are experimental. They don&apos;t protect against someone holding up a photo or a
					screen, so don&apos;t rely on face verification where someone has a reason to cheat.
				</p>
				<p>
					Accuracy hasn&apos;t been measured in a published study, so we can&apos;t give you a false match
					rate. An administrator can adjust the match threshold, and when a match is uncertain the kiosk
					rejects it and the student uses their PIN.
				</p>
			</>
		),
	},
	{
		id: "server",
		title: "What the AttendAI server stores",
		body: (
			<p>
				Your organisation&apos;s members, students, groups, timetable, attendance records and the history of
				corrections. Student PINs are stored as one-way hashes, never as the PINs themselves.
			</p>
		),
	},
	{
		id: "legal",
		title: "Legal responsibilities",
		body: (
			<>
				<p>
					AttendAI hasn&apos;t been assessed against UK GDPR or any other regulation. Keeping biometric data
					on the device and voluntary was a design choice, and it doesn&apos;t make anyone compliant by
					itself.
				</p>
				<p>
					Schools and other organisations that work with children need a data protection impact assessment and
					legal advice before using AttendAI.
				</p>
			</>
		),
	},
];

export default function PrivacyPage() {
	return (
		<>
			<PageIntro title="Privacy and face verification">
				<p>
					Face verification is optional. This page explains what it does, where the data goes and what it
					can&apos;t do. It describes how the product works and is not a legal privacy notice.
				</p>
			</PageIntro>

			<Container className="grid gap-10 pb-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-16">
				<nav aria-label="On this page" className="hidden lg:block">
					<ul className="sticky top-24 space-y-0.5 border-l">
						{SECTIONS.map((s) => (
							<li key={s.id}>
								<a
									href={`#${s.id}`}
									className="text-muted-foreground hover:border-foreground hover:text-foreground focus-visible:ring-ring -ml-px flex min-h-9 items-center border-l border-transparent py-1 pl-4 text-sm transition-colors outline-none focus-visible:ring-2"
								>
									{s.title}
								</a>
							</li>
						))}
					</ul>
				</nav>
				<div className="max-w-[42rem]">
					{SECTIONS.map((s) => (
						<section
							key={s.id}
							id={s.id}
							aria-labelledby={`${s.id}-heading`}
							className="scroll-mt-24 border-t py-10 first:border-t-0 first:pt-0"
						>
							<h2 id={`${s.id}-heading`} className="text-2xl font-semibold tracking-[-0.02em]">
								{s.title}
							</h2>
							<div className="text-muted-foreground mt-4 space-y-4 text-[1.0625rem] leading-7">{s.body}</div>
						</section>
					))}
				</div>
			</Container>

			<ClosingSlot title="Use it with PINs first">
				You can run AttendAI without ever switching on face verification, and add it later for adults who want
				it.
			</ClosingSlot>
		</>
	);
}
