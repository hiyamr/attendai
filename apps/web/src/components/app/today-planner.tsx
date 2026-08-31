"use client";

import { useEffect, useMemo, useState } from "react";

import { formatTime, formatTimeRange, localDateKey } from "@/lib/format";

import { PlannerBlock } from "./planner-block";

export type PlannerSession = {
	id: string;
	title: string;
	startsAt: string | Date;
	endsAt: string | Date;
	status: "scheduled" | "active" | "completed" | "cancelled";
	groupName: string | null;
	groupColour: string | null;
	expected: number;
	attended: number;
};

function minutesIntoDay(value: Date, timezone: string) {
	const [h = "0", m = "0"] = formatTime(value, timezone).split(":");
	return Number(h) * 60 + Number(m);
}

/**
 * Today's sessions on a time axis, like magnets on a wall planner, with a line marking now.
 * Overlapping sessions stack into separate lanes.
 */
export function TodayPlanner({ sessions, timezone }: { sessions: PlannerSession[]; timezone: string }) {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(new Date()), 30_000);
		return () => window.clearInterval(timer);
	}, []);

	const todayKey = localDateKey(now, timezone);
	const today = useMemo(
		() =>
			sessions
				.filter((s) => localDateKey(s.startsAt, timezone) === todayKey)
				.map((s) => ({
					...s,
					start: minutesIntoDay(new Date(s.startsAt), timezone),
					end: Math.max(
						minutesIntoDay(new Date(s.startsAt), timezone) + 30,
						localDateKey(s.endsAt, timezone) === todayKey
							? minutesIntoDay(new Date(s.endsAt), timezone)
							: 24 * 60,
					),
				}))
				.sort((a, b) => a.start - b.start),
		[sessions, timezone, todayKey],
	);

	const nowMinutes = minutesIntoDay(now, timezone);
	const firstStart = Math.min(...today.map((s) => s.start));
	const lastEnd = Math.max(...today.map((s) => s.end));
	const nearNow = nowMinutes >= firstStart - 120 && nowMinutes <= lastEnd + 120;
	const earliest = Math.min(firstStart - 60, nearNow ? nowMinutes - 30 : firstStart);
	const latest = Math.max(lastEnd + 60, nearNow ? nowMinutes + 30 : lastEnd);
	const startHour = Math.max(0, Math.floor(earliest / 60));
	const endHour = Math.min(24, Math.ceil(latest / 60));
	const span = (endHour - startHour) * 60;
	const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

	const lanes: (typeof today)[] = [];
	for (const session of today) {
		const lane = lanes.find((l) => (l.at(-1)?.end ?? 0) <= session.start);
		if (lane) lane.push(session);
		else lanes.push([session]);
	}
	const pct = (minutes: number) => `${((minutes - startHour * 60) / span) * 100}%`;
	const nowVisible = nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60;

	if (today.length === 0) {
		return (
			<div className="text-muted-foreground flex min-h-24 items-center justify-center rounded-md border border-dashed px-4 text-center text-sm">
				No sessions on the timetable today.
			</div>
		);
	}

	return (
		<div className="overflow-x-auto">
			<div className="relative min-w-[56rem]" style={{ height: `${2 + lanes.length * 3.75}rem` }}>
				<div aria-hidden className="absolute inset-x-0 top-0 h-6">
					{hours.map((hour) => (
						<span
							key={hour}
							className={`text-muted-foreground tabular absolute text-[0.6875rem] ${hour === startHour ? "" : "-translate-x-1/2"}`}
							style={{ left: pct(hour * 60) }}
						>
							{String(hour).padStart(2, "0")}:00
						</span>
					))}
				</div>
				<div aria-hidden className="absolute inset-x-0 top-6 bottom-0">
					{hours.map((hour) => (
						<span key={hour} className="bg-rule absolute inset-y-0 w-px" style={{ left: pct(hour * 60) }} />
					))}
				</div>
				<ol aria-label="Today's sessions" className="absolute inset-x-0 top-7 bottom-0">
					{lanes.flatMap((lane, laneIndex) =>
						lane.map((s) => (
							<li
								key={s.id}
								className="absolute h-[3.25rem] pr-1"
								style={{
									left: pct(s.start),
									width: `calc(${pct(s.end)} - ${pct(s.start)})`,
									top: `${laneIndex * 3.75}rem`,
								}}
							>
								<PlannerBlock
									href={`/app/sessions/${s.id}` as never}
									title={s.title}
									colour={s.groupColour}
									expected={s.expected}
									attended={s.attended}
									state={s.status}
									className="h-full"
									meta={
										<>
											{formatTimeRange(s.startsAt, s.endsAt, timezone)}
											{s.status !== "scheduled" && s.status !== "cancelled"
												? ` · ${s.attended}/${s.expected}`
												: ""}
										</>
									}
								/>
							</li>
						)),
					)}
				</ol>
				{nowVisible ? (
					<div className="pointer-events-none absolute top-5 bottom-0 w-0" style={{ left: pct(nowMinutes) }}>
						<span className="bg-now absolute -top-0.5 left-0 size-2 -translate-x-1/2 rounded-full" />
						<span className="bg-now absolute inset-y-0 left-0 w-px -translate-x-1/2" />
						<span className="sr-only">Now, {formatTime(now, timezone)}</span>
					</div>
				) : null}
			</div>
		</div>
	);
}
