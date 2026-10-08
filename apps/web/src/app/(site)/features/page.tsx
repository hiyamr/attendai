import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@attendai/shared/permissions";
import type { Metadata } from "next";

import { PlannerBlock } from "@/components/app/planner-block";
import { StatusPill } from "@/components/app/status";
import { ClosingSlot, Container, PageIntro, TextLink } from "@/components/site/site-ui";

export const metadata: Metadata = {
	title: "Features",
	description:
		"Groups and recurring timetables, check-in with a code and PIN, registers tutors can correct, reports, CSV import and export, and device pairing.",
};

const SECTIONS = [
	{ id: "timetables", label: "Groups and timetables" },
	{ id: "check-in", label: "Check-in at the door" },
	{ id: "registers", label: "Registers and corrections" },
	{ id: "reports", label: "Reports and CSV files" },
	{ id: "devices", label: "Kiosk devices" },
	{ id: "roles", label: "Roles" },
] as const;

const ROLES = (["owner", "admin", "tutor"] as const).map((key) => ({
	role: ROLE_LABELS[key],
	body: ROLE_DESCRIPTIONS[key],
}));

function Block({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
	return (
		<section
			id={id}
			aria-labelledby={`${id}-heading`}
			className="scroll-mt-24 border-t py-12 first:border-t-0 first:pt-0"
		>
			<h2 id={`${id}-heading`} className="text-2xl font-semibold tracking-[-0.02em] sm:text-[1.75rem]">
				{title}
			</h2>
			<div className="text-muted-foreground mt-4 max-w-[40rem] space-y-4 text-[1.0625rem] leading-7">
				{children}
			</div>
		</section>
	);
}

/** The parts of one session's timing, drawn on a short time axis. */
function SessionTiming() {
	const marks = [
		{ at: 0, label: "15:45", note: "Check-in opens" },
		{ at: 25, label: "16:00", note: "Session starts" },
		{ at: 41.6, label: "16:10", note: "Late after this" },
		{ at: 100, label: "17:00", note: "Session ends" },
	];
	return (
		<figure className="bg-surface m-0 mt-8 max-w-[40rem] rounded-lg border p-4 sm:p-5">
			<p className="sr-only">
				Example session timing: check-in opens at 15:45, the session starts at 16:00, anyone checking in after
				16:10 is marked late, and the session ends at 17:00.
			</p>
			<div aria-hidden className="relative pt-1">
				<PlannerBlock
					title="GCSE Maths"
					colour="moss"
					expected={9}
					attended={6}
					state="active"
					className="ml-[25%]"
					meta="16:00–17:00"
				/>
				<div className="bg-border-strong relative mt-3 h-px">
					<span className="bg-present-soft absolute inset-y-[-3px] left-0 w-[41.6%] rounded-full" />
				</div>
				<ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:hidden">
					{marks.map((m) => (
						<li key={m.label}>
							<span className="tabular block font-medium">{m.label}</span>
							<span className="text-muted-foreground block">{m.note}</span>
						</li>
					))}
				</ul>
				<ol className="relative mt-2 hidden h-10 text-xs sm:block">
					{marks.map((m, i) => (
						<li
							key={m.label}
							className={
								i === 0
									? "absolute"
									: i === marks.length - 1
										? "absolute -translate-x-full text-right"
										: "absolute -translate-x-1/2 text-center"
							}
							style={{ left: `${m.at}%` }}
						>
							<span className="tabular block font-medium">{m.label}</span>
							<span className="text-muted-foreground block whitespace-nowrap">{m.note}</span>
						</li>
					))}
				</ol>
			</div>
		</figure>
	);
}

export default function FeaturesPage() {
	return (
		<>
			<PageIntro title="What AttendAI does">
				<p>
					It covers the timetable, the check-in at the door, the register and the reports afterwards. Face
					verification is optional and still experimental.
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
									{s.label}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div>
					<Block id="timetables" title="Groups and timetables">
						<p>
							Put students into groups, then give each group its sessions. A session can happen once or repeat
							on a schedule. Times follow your organisation&apos;s time zone, so a 16:00 class is still at
							16:00 after the clocks change.
						</p>
						<p>
							Each session has a check-in window, which sets when the kiosk starts and stops accepting
							check-ins, and a late threshold. Anyone who checks in after the threshold is marked late.
						</p>
						<SessionTiming />
					</Block>

					<Block id="check-in" title="Check-in at the door">
						<p>
							Students type their student code and PIN on the kiosk. PINs are six to eight digits, and easy
							ones such as 123456 are refused. A tutor can also mark a student from the session page.
						</p>
						<p>
							Adults who agree to it can check in by face instead. They tap the button and look at the camera,
							and the kiosk compares them only with the students enrolled for the session that&apos;s open. If
							it isn&apos;t sure, it asks for their code. It is experimental and off until an administrator
							switches it on. <TextLink href="/privacy">How face verification works</TextLink>
						</p>
					</Block>

					<Block id="registers" title="Registers and corrections">
						<p>Every session has a register with one of four marks for each student.</p>
						<ul className="flex flex-wrap gap-2" aria-label="Attendance marks">
							{(["present", "late", "absent", "excused"] as const).map((s) => (
								<li key={s}>
									<StatusPill status={s} />
								</li>
							))}
						</ul>
						<p>
							When a tutor changes a mark, AttendAI asks for a reason and keeps it with the record, along with
							who changed it and when. A tutor&apos;s mark is never overwritten by a later kiosk check-in.
						</p>
					</Block>

					<Block id="reports" title="Reports and CSV files">
						<p>Reports show attendance rates over time and by day of the week.</p>
						<p>
							You can import students from a CSV file instead of typing them in, and export registers as CSV
							for a spreadsheet or your own records.
						</p>
					</Block>

					<Block id="devices" title="Kiosk devices">
						<p>
							To set up a kiosk, an administrator creates a one-time pairing code in AttendAI and enters it on
							the laptop. Each kiosk can be limited to the groups it should see.
						</p>
						<p>
							If a laptop is lost or retired, revoke it from the devices page and it can no longer sync with
							your workspace. Dedicated touchscreen devices are planned.{" "}
							<TextLink href="/hardware">Hardware</TextLink>
						</p>
					</Block>

					<Block id="roles" title="Roles">
						<p>There are three, and a solo tutor only needs the first.</p>
						<dl className="divide-y border-y">
							{ROLES.map((r) => (
								<div key={r.role} className="grid gap-1 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-4">
									<dt className="text-foreground font-medium">{r.role}</dt>
									<dd>{r.body}</dd>
								</div>
							))}
						</dl>
					</Block>
				</div>
			</Container>

			<ClosingSlot title="Try it with one group first">
				Set up a workspace, add a group and its timetable, and pair a laptop for the door.
			</ClosingSlot>
		</>
	);
}
