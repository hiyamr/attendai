import type { Metadata } from "next";

import { ClosingSlot, Container, PageIntro, SectionHeading } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: "Hardware",
	description:
		"The attendance kiosk runs on a laptop today, using its screen and, for face verification, its webcam. Dedicated touchscreen devices are planned but not available.",
};

const ROWS = [
	{ label: "Status", laptop: "Available now", device: "Planned, not available and not tested" },
	{
		label: "What it is",
		laptop: "A laptop on a desk by the door",
		device: "A small touchscreen on a wall or desk, for example one built on a Raspberry Pi",
	},
	{
		label: "Code and PIN check-in",
		laptop: "With the keyboard, or the screen if it's a touchscreen",
		device: "Planned",
	},
	{ label: "Face verification", laptop: "Uses the laptop's webcam, if you switch it on", device: "Planned" },
	{ label: "Tried so far on", laptop: "Windows laptops with a built-in webcam", device: "Nothing yet" },
];

export default function HardwarePage() {
	return (
		<>
			<PageIntro title="The kiosk runs on a laptop">
				<p>
					Its screen shows the check-in, and its webcam is used for face verification if you turn that on.
					Dedicated touchscreen devices are planned, but you can&apos;t get one yet.
				</p>
			</PageIntro>

			<Container className="pb-4">
				<div className="bg-surface overflow-hidden rounded-lg border">
					<table className="w-full text-left text-[0.9375rem]">
						<caption className="sr-only">
							The laptop kiosk compared with the planned touchscreen device
						</caption>
						<thead>
							<tr className="border-b">
								<td className="hidden w-[24%] px-5 py-3 sm:table-cell" />
								<th scope="col" className="px-4 py-3 font-semibold sm:px-5">
									Laptop
								</th>
								<th scope="col" className="border-l border-dashed px-4 py-3 font-semibold sm:px-5">
									Touchscreen device
								</th>
							</tr>
						</thead>
						<tbody>
							{ROWS.map((row) => (
								<tr key={row.label} className="border-b align-top last:border-b-0">
									<th
										scope="row"
										className="text-muted-foreground hidden px-5 py-3.5 font-normal sm:table-cell"
									>
										{row.label}
									</th>
									<td className="px-4 py-3.5 sm:px-5">
										<span className="text-muted-foreground mb-1 block text-xs sm:hidden">{row.label}</span>
										{row.laptop}
									</td>
									<td className="text-muted-foreground border-l border-dashed px-4 py-3.5 sm:px-5">
										<span className="mb-1 block text-xs sm:hidden">{row.label}</span>
										{row.device}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</Container>

			<section aria-labelledby="laptop-heading">
				<Container className="grid gap-10 py-20 sm:py-24 lg:grid-cols-2 lg:gap-16">
					<SectionHeading id="laptop-heading" title="What the laptop runs">
						<p>
							The kiosk is a page in the browser plus a small AttendAI service on the same laptop. The service
							looks after the camera and holds check-ins until they have been sent to your workspace.
						</p>
						<p>
							We build and test on Windows laptops with a built-in webcam, so that is the setup we can speak
							for today.
						</p>
					</SectionHeading>
					<SectionHeading id="camera-heading" title="When the camera is on">
						<p>
							The camera runs only during a face check-in or an enrolment that someone has started. The rest
							of the time it is off, and if nobody uses face verification the webcam is never needed.
						</p>
					</SectionHeading>
				</Container>
			</section>

			<section aria-labelledby="devices-heading" className="border-t">
				<Container className="py-20 sm:py-24">
					<SectionHeading id="devices-heading" title="Adding and removing kiosks">
						<p>
							An administrator creates a one-time pairing code in AttendAI and types it on the laptop. Each
							kiosk is assigned the groups it should show, and the devices page lists every kiosk you have
							paired.
						</p>
						<p>
							If a laptop goes missing, revoke it there. It can no longer sync with your workspace, and you
							can pair a replacement with a new code.
						</p>
					</SectionHeading>
				</Container>
			</section>

			<ClosingSlot title="Start with a laptop by the door">
				Create a workspace, then pair a laptop from the devices page when you are ready to try the kiosk.
			</ClosingSlot>
		</>
	);
}
