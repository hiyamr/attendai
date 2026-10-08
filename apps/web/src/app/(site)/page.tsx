import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { KioskScreen } from "@/components/site/kiosk-screen";
import { PlannerDemo } from "@/components/site/planner-demo";
import { RegisterSample } from "@/components/site/register-sample";
import { ClosingSlot, Container, LinkButton, SectionHeading, TextLink } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: { absolute: "AttendAI: attendance registers for tutors and tutoring centres" },
	description:
		"Students check in at the door on a laptop kiosk with a code and a PIN, and your timetable fills in as they arrive. For private tutors, tutoring centres and training providers.",
};

const METHODS = [
	{
		title: "Code and PIN",
		body: "The usual way in. It needs a keyboard or a touchscreen and nothing else.",
	},
	{
		title: "Marked by the tutor",
		body: "For a forgotten PIN or a first visit. The tutor marks the student from the session page on a phone or laptop.",
	},
	{
		title: "Face check-in, if they want it",
		body: "Adults who agree can check in by looking at the camera. The kiosk only compares them with the students booked into that session, and asks for their code when it isn't sure. It's experimental, so the PIN is always there as well.",
	},
];

const STORAGE = [
	{ what: "Face templates, for students who enrolled", where: "On the attendance device, encrypted" },
	{ what: "Camera images", where: "Not kept anywhere" },
	{ what: "Check-ins that haven't been sent yet", where: "On the attendance device until it's back online" },
	{ what: "Students, groups, timetables and registers", where: "Your AttendAI workspace" },
];

const ROLES = (["owner", "admin", "tutor"] as const).map((key) => ({
	role: ROLE_LABELS[key],
	body: ROLE_DESCRIPTIONS[key],
}));

export default function LandingPage() {
	return (
		<>
			<Container className="pt-10 pb-16 sm:pt-14 sm:pb-24">
				<div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-10">
					<h1 className="min-w-0 text-[2.5rem] leading-[1.02] font-semibold tracking-[-0.032em] [overflow-wrap:break-word] sm:text-[3.5rem] lg:col-span-7 lg:text-[4.25rem]">
						Registers that fill in as students arrive
					</h1>
					<div className="lg:col-span-5 lg:pb-2">
						<p className="text-muted-foreground max-w-[30rem] text-lg leading-8">
							AttendAI turns a laptop by the door into a check-in kiosk for tutors, tutoring centres and
							training providers.
						</p>
						<div className="mt-6 flex flex-col gap-3 sm:flex-row">
							<LinkButton href="/sign-up">Create an account</LinkButton>
							<LinkButton href="/how-it-works" variant="outline">
								See how it works
							</LinkButton>
						</div>
					</div>
				</div>
				<PlannerDemo className="mt-10 sm:mt-12" />
			</Container>

			<section aria-labelledby="door-heading" className="border-t">
				<Container className="grid gap-12 py-20 sm:py-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
					<KioskScreen step="pin" className="order-2 lg:order-1" />
					<div className="order-1 lg:order-2">
						<SectionHeading id="door-heading" title="Students check in at the door with a code and a PIN">
							<p>
								Every student has a short code and a PIN of their own. They type both on the kiosk and their
								session on your timetable fills in. Anyone who arrives after the late threshold you set is
								marked late.
							</p>
						</SectionHeading>
						<dl className="mt-8 divide-y border-y">
							{METHODS.map((m) => (
								<div key={m.title} className="py-4">
									<dt className="font-medium">{m.title}</dt>
									<dd className="text-muted-foreground mt-1 leading-7">{m.body}</dd>
								</div>
							))}
						</dl>
					</div>
				</Container>
			</section>

			<section aria-labelledby="tutor-heading" className="border-t">
				<Container className="grid gap-12 py-20 sm:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-16">
					<SectionHeading id="tutor-heading" title="The tutor has the last word">
						<p>
							A tutor&apos;s mark always beats an automatic check-in. If a tutor has marked someone absent, a
							later check-in at the kiosk won&apos;t change it.
						</p>
						<p>Every change needs a reason, and the register records who made it and when.</p>
					</SectionHeading>
					<RegisterSample />
				</Container>
			</section>

			<section aria-labelledby="privacy-heading" className="border-t">
				<Container className="py-20 sm:py-28">
					<SectionHeading id="privacy-heading" title="Face data stays on the attendance device">
						<p>
							Face verification is off until you switch it on. When a student enrols, their face template is
							made on the kiosk and stored there, encrypted with the operating system&apos;s key store. It is
							never sent to the AttendAI server.
						</p>
					</SectionHeading>
					<div className="bg-surface mt-10 overflow-hidden rounded-lg border">
						<table className="w-full text-left text-[0.9375rem]">
							<caption className="sr-only">Where AttendAI keeps each kind of data</caption>
							<thead>
								<tr className="text-muted-foreground border-b text-xs">
									<th scope="col" className="px-4 py-2.5 font-normal sm:px-5">
										What
									</th>
									<th scope="col" className="px-4 py-2.5 font-normal sm:px-5">
										Where it&apos;s kept
									</th>
								</tr>
							</thead>
							<tbody>
								{STORAGE.map((row) => (
									<tr key={row.what} className="border-b align-top last:border-b-0">
										<th scope="row" className="w-1/2 px-4 py-3.5 font-medium sm:px-5">
											{row.what}
										</th>
										<td className="text-muted-foreground px-4 py-3.5 sm:px-5">{row.where}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<p className="mt-6 text-[1.0625rem]">
						<TextLink href="/privacy">How face verification works, and its limits</TextLink>
					</p>
				</Container>
			</section>

			<section aria-labelledby="roles-heading" className="border-t">
				<Container className="grid gap-10 py-20 sm:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
					<SectionHeading id="roles-heading" title="For one tutor or a whole centre">
						<p>
							If you teach on your own, you are the owner and that&apos;s the whole setup. A centre can invite
							administrators and tutors.
						</p>
					</SectionHeading>
					<dl className="divide-y border-y">
						{ROLES.map((r) => (
							<div key={r.role} className="grid gap-1 py-5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
								<dt className="font-medium">{r.role}</dt>
								<dd className="text-muted-foreground leading-7">{r.body}</dd>
							</div>
						))}
					</dl>
				</Container>
			</section>

			<ClosingSlot title="Put your first session on the board">
				Create a workspace, add your students (a CSV file works) and pair a laptop as the kiosk.
			</ClosingSlot>
		</>
	);
}
