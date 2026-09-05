"use client";

import { Button } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

import { GroupSwatch } from "@/components/app/group";
import { PlannerBlock } from "@/components/app/planner-block";
import { MethodLabel, StatusPill } from "@/components/app/status";

/*
 * A fictional Thursday afternoon at a tutoring centre. The clock runs from 15:48 to 16:14,
 * one minute per tick; check-in windows open at 15:50 and check-ins arrive at the door.
 * Everything on screen is derived from the current minute, so the end state is just the last minute.
 */

const HOUR = 60;
const AXIS_START = 15 * HOUR;
const AXIS_END = 20 * HOUR;
const CLOCK_START = 15 * HOUR + 48;
const CLOCK_END = 16 * HOUR + 14;
const TICK_MS = 600;

type DemoSession = {
	id: string;
	title: string;
	colour: string;
	start: number;
	end: number;
	expected: number;
	lane: 0 | 1;
	/** Minute the check-in window opens. Sessions without one stay as drawn. */
	opensAt?: number;
	fixed?: { state: "completed"; attended: number };
	lateAfterMinutes?: number;
};

const SESSIONS: DemoSession[] = [
	{
		id: "english",
		title: "Year 9 English",
		colour: "clay",
		start: 15 * HOUR,
		end: 16 * HOUR,
		expected: 8,
		lane: 0,
		fixed: { state: "completed", attended: 7 },
	},
	{
		id: "maths",
		title: "GCSE Maths",
		colour: "moss",
		start: 16 * HOUR,
		end: 17 * HOUR,
		expected: 9,
		lane: 0,
		opensAt: 15 * HOUR + 50,
	},
	{
		id: "first-aid",
		title: "First aid course",
		colour: "ink",
		start: 16 * HOUR,
		end: 17 * HOUR + 30,
		expected: 6,
		lane: 1,
		opensAt: 15 * HOUR + 50,
	},
	{
		id: "reading",
		title: "Year 6 reading",
		colour: "ochre",
		start: 17 * HOUR,
		end: 18 * HOUR,
		expected: 6,
		lane: 0,
	},
	{
		id: "esol",
		title: "Adult ESOL",
		colour: "plum",
		start: 18 * HOUR,
		end: 19 * HOUR + 30,
		expected: 10,
		lane: 0,
	},
];

type CheckIn = {
	id: string;
	at: number;
	session: DemoSession["id"];
	name: string;
	method: "pin" | "face" | "manual";
	status: "present" | "late";
};

// Face verification appears only on the adult course: it is for consenting adults.
const CHECK_INS: CheckIn[] = [
	{ id: "c1", at: 15 * HOUR + 52, session: "maths", name: "Owen B.", method: "pin", status: "present" },
	{
		id: "c2",
		at: 15 * HOUR + 53,
		session: "first-aid",
		name: "Martin H.",
		method: "face",
		status: "present",
	},
	{ id: "c3", at: 15 * HOUR + 54, session: "maths", name: "Yusuf A.", method: "pin", status: "present" },
	{ id: "c4", at: 15 * HOUR + 55, session: "maths", name: "Ellie M.", method: "pin", status: "present" },
	{ id: "c5", at: 15 * HOUR + 56, session: "first-aid", name: "Gwen T.", method: "pin", status: "present" },
	{ id: "c6", at: 15 * HOUR + 57, session: "maths", name: "Callum R.", method: "manual", status: "present" },
	{
		id: "c7",
		at: 15 * HOUR + 58,
		session: "first-aid",
		name: "Sandra O.",
		method: "face",
		status: "present",
	},
	{ id: "c8", at: 15 * HOUR + 59, session: "maths", name: "Zofia P.", method: "pin", status: "present" },
	{ id: "c9", at: 16 * HOUR, session: "maths", name: "Imran S.", method: "pin", status: "present" },
	{ id: "c10", at: 16 * HOUR + 2, session: "first-aid", name: "Dev P.", method: "pin", status: "present" },
	{ id: "c11", at: 16 * HOUR + 3, session: "maths", name: "Bethany L.", method: "pin", status: "present" },
	{ id: "c12", at: 16 * HOUR + 6, session: "first-aid", name: "Alan F.", method: "face", status: "present" },
	{ id: "c13", at: 16 * HOUR + 12, session: "maths", name: "Josh D.", method: "pin", status: "late" },
];

const LOG_ROWS = 4;

function clock(minutes: number) {
	return `${String(Math.floor(minutes / HOUR)).padStart(2, "0")}:${String(minutes % HOUR).padStart(2, "0")}`;
}

function range(session: DemoSession) {
	return `${clock(session.start)}–${clock(session.end)}`;
}

function pct(minutes: number) {
	return ((minutes - AXIS_START) / (AXIS_END - AXIS_START)) * 100;
}

function snapshot(minute: number) {
	const arrived = CHECK_INS.filter((c) => c.at <= minute);
	const sessions = SESSIONS.map((s) => {
		if (s.fixed) return { ...s, state: s.fixed.state, attended: s.fixed.attended };
		const open = s.opensAt !== undefined && minute >= s.opensAt;
		return {
			...s,
			state: open ? ("active" as const) : ("scheduled" as const),
			attended: arrived.filter((c) => c.session === s.id).length,
		};
	});
	return { sessions, log: arrived.slice(-LOG_ROWS).reverse() };
}

const sessionById = new Map(SESSIONS.map((s) => [s.id, s]));

export function PlannerDemo({ className }: { className?: string }) {
	const [minute, setMinute] = useState(CLOCK_START);
	const [running, setRunning] = useState(false);
	const done = minute >= CLOCK_END;

	// Start once on mount. Under reduced motion, show the finished afternoon instead.
	useEffect(() => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setMinute(CLOCK_END);
			return;
		}
		const timer = window.setTimeout(() => setRunning(true), 700);
		return () => window.clearTimeout(timer);
	}, []);

	useEffect(() => {
		if (!running || done) return;
		const timer = window.setInterval(() => setMinute((m) => Math.min(CLOCK_END, m + 1)), TICK_MS);
		return () => window.clearInterval(timer);
	}, [running, done]);

	const { sessions, log } = snapshot(minute);

	function toggle() {
		if (done) {
			setMinute(CLOCK_START);
			setRunning(true);
		} else setRunning((r) => !r);
	}

	const control = done
		? { label: "Play again", icon: RotateCcw }
		: running
			? { label: "Pause", icon: Pause }
			: { label: "Play", icon: Play };
	const ControlIcon = control.icon;

	return (
		<section
			aria-labelledby="demo-title"
			className={cn("bg-surface overflow-hidden rounded-lg border", className)}
		>
			<div className="flex items-center gap-3 border-b px-4 py-3 sm:px-5">
				<div className="min-w-0">
					<h2 id="demo-title" className="text-sm font-medium tracking-normal">
						Example timetable
					</h2>
					<p className="text-muted-foreground truncate text-xs">A Thursday at a made-up tutoring centre</p>
				</div>
				<p className="tabular ml-auto text-lg font-semibold">
					<span className="sr-only">Example clock: </span>
					{clock(minute)}
				</p>
				<Button variant="outline" size="sm" onClick={toggle} className="shrink-0">
					<ControlIcon aria-hidden />
					{control.label}
				</Button>
			</div>

			{/* Wide screens: the time axis, as on the dashboard. */}
			<div className="hidden px-5 pt-3 pb-4 md:block">
				<div className="relative h-[9.5rem]">
					<div aria-hidden className="absolute inset-x-0 top-0 h-5">
						{Array.from({ length: (AXIS_END - AXIS_START) / HOUR + 1 }, (_, i) => AXIS_START + i * HOUR).map(
							(m, i, all) => (
								<span
									key={m}
									className={cn(
										"text-muted-foreground tabular absolute text-[0.6875rem]",
										i === 0 ? "" : i === all.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
									)}
									style={{ left: `${pct(m)}%` }}
								>
									{clock(m)}
								</span>
							),
						)}
					</div>
					<div aria-hidden className="absolute inset-x-0 top-6 bottom-0">
						{Array.from({ length: (AXIS_END - AXIS_START) / HOUR + 1 }, (_, i) => (
							<span
								key={i}
								className="bg-rule absolute inset-y-0 w-px"
								style={{ left: `${pct(AXIS_START + i * HOUR)}%` }}
							/>
						))}
					</div>
					<ol aria-label="Sessions on the example timetable" className="absolute inset-x-0 top-7 bottom-0">
						{sessions.map((s) => (
							<li
								key={s.id}
								className="absolute h-[3.25rem] pr-1"
								style={{
									left: `${pct(s.start)}%`,
									width: `${pct(s.end) - pct(s.start)}%`,
									top: `${s.lane * 3.75}rem`,
								}}
							>
								<PlannerBlock
									title={s.title}
									colour={s.colour}
									expected={s.expected}
									attended={s.attended}
									state={s.state}
									className="h-full"
									meta={
										<BlockMeta range={range(s)} state={s.state} attended={s.attended} expected={s.expected} />
									}
								/>
							</li>
						))}
					</ol>
					<div
						aria-hidden
						className="pointer-events-none absolute top-5 bottom-0 left-0 w-full transition-transform duration-500 ease-linear"
						style={{ transform: `translateX(${pct(minute)}%)` }}
					>
						<span className="bg-now absolute -top-0.5 left-0 size-2 -translate-x-1/2 rounded-full" />
						<span className="bg-now absolute inset-y-0 left-0 w-px -translate-x-1/2" />
					</div>
				</div>
			</div>

			{/* Narrow screens: the same sessions as a day column. */}
			<ol
				aria-label="Sessions on the example timetable"
				className="flex flex-col gap-1.5 px-4 pt-3 pb-4 md:hidden"
			>
				{sessions.map((s) => (
					<li key={s.id}>
						<PlannerBlock
							title={s.title}
							colour={s.colour}
							expected={s.expected}
							attended={s.attended}
							state={s.state}
							meta={
								<BlockMeta range={range(s)} state={s.state} attended={s.attended} expected={s.expected} />
							}
						/>
					</li>
				))}
			</ol>

			<div className="bg-background/40 border-t px-4 py-3 sm:px-5">
				<h3 className="text-muted-foreground text-xs font-medium tracking-normal">Latest check-ins</h3>
				<ol className="mt-2 flex min-h-[10.5rem] flex-col gap-1.5" aria-label="Latest check-ins">
					{log.length === 0 ? (
						<li className="text-muted-foreground flex h-10 items-center rounded-md border border-dashed px-3 text-sm">
							Waiting for the first check-in
						</li>
					) : (
						log.map((c) => {
							const session = sessionById.get(c.session);
							return (
								<li
									key={c.id}
									className="fade-in slide-in-from-top-1 animate-in bg-surface grid h-10 grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 rounded-md border px-3 duration-300 sm:grid-cols-[3rem_minmax(0,1fr)_9.5rem_auto]"
								>
									<span className="text-muted-foreground tabular text-xs">{clock(c.at)}</span>
									<span className="flex min-w-0 items-center gap-2 text-sm">
										<span className="truncate font-medium">{c.name}</span>
										<span className="text-muted-foreground hidden min-w-0 items-center gap-1.5 text-xs sm:inline-flex">
											<GroupSwatch colour={session?.colour} />
											<span className="truncate">{session?.title}</span>
										</span>
									</span>
									<span className="hidden sm:block">
										<MethodLabel method={c.method} />
									</span>
									<StatusPill status={c.status} />
								</li>
							);
						})
					)}
				</ol>
			</div>
		</section>
	);
}

function BlockMeta({
	range,
	state,
	attended,
	expected,
}: {
	range: string;
	state: string;
	attended: number;
	expected: number;
}) {
	return (
		<span className="flex justify-between gap-2">
			<span>{range}</span>
			{state === "scheduled" ? null : (
				<span>
					{attended} of {expected}
				</span>
			)}
		</span>
	);
}
