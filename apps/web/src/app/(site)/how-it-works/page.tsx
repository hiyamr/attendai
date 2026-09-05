import type { Metadata } from "next";

import { KioskScreen } from "@/components/site/kiosk-screen";
import { RegisterSample } from "@/components/site/register-sample";
import { ClosingSlot, Container, PageIntro } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: "How it works",
	description:
		"Set up a workspace, add groups and a timetable, pair a laptop for the door, and students check in as they arrive. Tutors check and correct the register.",
};

type Step = { title: string; body: React.ReactNode; visual?: React.ReactNode };

const STEPS: Step[] = [
	{
		title: "Create your workspace",
		body: (
			<>
				<p>
					Sign up, name your organisation and set its time zone. Add students one at a time or import them
					from a CSV file.
				</p>
				<p>Each student gets a student code, and you set a PIN for them.</p>
			</>
		),
	},
	{
		title: "Add groups and a timetable",
		body: (
			<>
				<p>
					Put students into groups and give each group its sessions, either one-off or recurring. Choose how
					early check-in opens and how many minutes after the start someone counts as late.
				</p>
				<p>In a centre, this is also when you assign tutors to their groups.</p>
			</>
		),
	},
	{
		title: "Pair a laptop for the door",
		body: (
			<>
				<p>
					Create a one-time pairing code in AttendAI and enter it on the laptop you&apos;ll use as the kiosk.
					From then on it shows the current session for the groups assigned to it.
				</p>
				<p>
					If you use face verification, students who have given consent are enrolled on this device, and their
					face data stays on it.
				</p>
			</>
		),
	},
	{
		title: "Students check in as they arrive",
		body: (
			<>
				<p>
					They type their code and PIN, or use face verification if they chose it. The kiosk greets them by
					first name and initial and shows nothing about anyone else.
				</p>
				<p>
					If the internet drops, the kiosk keeps taking check-ins and sends them when the connection returns.
					Each kiosk has a time-limited permission to work offline, so one that stays offline past that limit
					stops taking check-ins until it reconnects.
				</p>
			</>
		),
		visual: <KioskScreen step="done" />,
	},
	{
		title: "Tutors check the register",
		body: (
			<>
				<p>
					The session fills in on the tutor&apos;s timetable as people arrive. Tutors mark anyone who
					couldn&apos;t use the kiosk and fix mistakes, giving a reason for each change.
				</p>
				<p>Reports and CSV exports are built from the same records.</p>
			</>
		),
		visual: <RegisterSample />,
	},
];

export default function HowItWorksPage() {
	return (
		<>
			<PageIntro title="From sign-up to a full register">
				<p>Five steps. The first three happen once, and the last two happen at every session.</p>
			</PageIntro>

			<Container>
				<ol className="border-t">
					{STEPS.map((step, i) => (
						<li
							key={step.title}
							className="grid gap-6 border-b py-12 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:py-16 lg:grid-cols-[4.5rem_minmax(0,5fr)_minmax(0,6fr)] lg:gap-12"
						>
							<span
								aria-hidden
								className="text-primary tabular text-[2.5rem] leading-none font-semibold tracking-[-0.03em]"
							>
								{i + 1}
							</span>
							<div className="max-w-[34rem]">
								<h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-[1.75rem]">
									<span className="sr-only">Step {i + 1}: </span>
									{step.title}
								</h2>
								<div className="text-muted-foreground mt-4 space-y-4 text-[1.0625rem] leading-7">
									{step.body}
								</div>
							</div>
							{step.visual ? <div className="sm:col-start-2 lg:col-start-3">{step.visual}</div> : null}
						</li>
					))}
				</ol>
			</Container>

			<ClosingSlot title="Set up your first group">
				It takes a workspace, a few students and the laptop you&apos;ll put by the door.
			</ClosingSlot>
		</>
	);
}
