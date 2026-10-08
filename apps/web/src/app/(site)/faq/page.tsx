import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";

import { ClosingSlot, Container, PageIntro, TextLink } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: "Questions",
	description:
		"Answers about who AttendAI is for, what you need to start, face verification, what happens when the internet drops, and working with children.",
};

const QUESTIONS: { q: string; a: React.ReactNode }[] = [
	{
		q: "Who is AttendAI for?",
		a: <p>Private tutors who work alone, tutoring centres and training providers.</p>,
	},
	{
		q: "What do I need to start?",
		a: (
			<p>
				An account and a laptop to put by the door. Each student needs a student code and a PIN, which you set
				up in AttendAI. You can import students from a CSV file.
			</p>
		),
	},
	{
		q: "Do students need a phone or an app?",
		a: <p>No. They check in on the kiosk at the door.</p>,
	},
	{
		q: "Do students have to use face verification?",
		a: (
			<p>
				No. It is off until an administrator switches it on, it is only for adults who agree to it, and it is
				still experimental. A PIN or a tutor&apos;s mark works for everyone.
			</p>
		),
	},
	{
		q: "Does the camera record anything?",
		a: (
			<p>
				The camera runs only when someone starts a face check-in or an enrolment, and photos aren&apos;t kept.
				Face templates stay on the attendance device, encrypted, and are never sent to the AttendAI server.{" "}
				<TextLink href="/privacy">More about face data</TextLink>
			</p>
		),
	},
	{
		q: "How accurate is face verification?",
		a: (
			<p>
				We don&apos;t know yet in numbers, because accuracy hasn&apos;t been measured in a published study.
				The match threshold can be adjusted, and when the kiosk isn&apos;t sure it asks for the student&apos;s
				code, or they use their PIN. Liveness checks are experimental and won&apos;t stop someone using a
				photo.
			</p>
		),
	},
	{
		q: "What happens if the internet goes down during a session?",
		a: (
			<p>
				The kiosk keeps taking check-ins and sends them when the connection comes back. Each kiosk has a
				permission to work offline that lasts for a set time. If it stays offline past that, it stops taking
				check-ins until it can reconnect.
			</p>
		),
	},
	{
		q: "Can a tutor overrule the kiosk?",
		a: (
			<p>
				Yes. A tutor&apos;s mark always wins over an automatic check-in. Changing a mark needs a reason, and
				the change is logged with who made it and when.
			</p>
		),
	},
	{
		q: "Can I use AttendAI with children?",
		a: (
			<p>
				Face verification is for consenting adults only. AttendAI hasn&apos;t been assessed against UK GDPR or
				any other regulation, so schools and others working with children need a data protection impact
				assessment and legal advice first.
			</p>
		),
	},
	{
		q: "Does it handle time zones and the clocks changing?",
		a: (
			<p>
				Yes. Recurring sessions follow your organisation&apos;s time zone, so a 16:00 class stays at 16:00
				after the clocks go forward or back.
			</p>
		),
	},
	{
		q: "Can I get my data out?",
		a: <p>Yes. Registers export as CSV files, which open in any spreadsheet.</p>,
	},
	{
		q: "Can I use a Raspberry Pi or another touchscreen device?",
		a: (
			<p>
				Not yet. Dedicated touchscreen devices, for example ones built on a Raspberry Pi, are planned but not
				available or tested. Today the kiosk runs on a laptop. <TextLink href="/hardware">Hardware</TextLink>
			</p>
		),
	},
];

export default function FaqPage() {
	return (
		<>
			<PageIntro title="Questions">
				<p>The things people usually want to know before they set up a kiosk.</p>
			</PageIntro>

			<Container>
				<div className="max-w-[48rem] divide-y border-y">
					{QUESTIONS.map((item) => (
						<details key={item.q} className="group">
							<summary className="focus-visible:ring-ring flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-[1.0625rem] font-medium outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
								<h2 className="text-[1.0625rem] font-medium tracking-normal">{item.q}</h2>
								<ChevronDown
									aria-hidden
									className="text-muted-foreground size-5 shrink-0 transition-transform duration-200 group-open:rotate-180"
								/>
							</summary>
							<div className="text-muted-foreground max-w-[40rem] pb-5 leading-7">{item.a}</div>
						</details>
					))}
				</div>
			</Container>

			<ClosingSlot title="Still deciding?">
				Create an account and set up one group. You don&apos;t need to switch on face verification to try it.
			</ClosingSlot>
		</>
	);
}
