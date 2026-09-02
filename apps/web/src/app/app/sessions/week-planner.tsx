import { cn } from "@attendai/ui/lib/utils";

import { PlannerBlock } from "@/components/app/planner-block";
import { formatDayDate, formatTime, formatTimeRange, localDateKey } from "@/lib/format";

type Session = {
	id: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
	status: "scheduled" | "active" | "completed" | "cancelled";
	groupName: string | null;
	groupColour: string | null;
	expected: number;
	attended: number;
};

const ROW_REM = 3.25;

function minutes(value: Date, timezone: string) {
	const [h = "0", m = "0"] = formatTime(value, timezone).split(":");
	return Number(h) * 60 + Number(m);
}

/** The week as a wall planner: days across, hours down, sessions as magnet blocks. */
export function WeekPlanner({
	days,
	sessions,
	timezone,
	todayKey,
}: {
	days: string[];
	sessions: Session[];
	timezone: string;
	todayKey: string;
}) {
	const placed = sessions.map((s) => {
		const start = minutes(s.startsAt, timezone);
		const end = Math.max(
			start + 30,
			localDateKey(s.endsAt, timezone) === localDateKey(s.startsAt, timezone)
				? minutes(s.endsAt, timezone)
				: 24 * 60,
		);
		return { ...s, day: localDateKey(s.startsAt, timezone), start, end };
	});
	const first = Math.min(8, ...placed.map((p) => Math.floor(p.start / 60)));
	const last = Math.max(19, ...placed.map((p) => Math.ceil(p.end / 60)));
	const hours = Array.from({ length: last - first }, (_, i) => first + i);
	const top = (m: number) => `${((m - first * 60) / 60) * ROW_REM}rem`;

	return (
		<div className="bg-surface overflow-x-auto rounded-lg border">
			<div className="grid min-w-[52rem] grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
				<div className="bg-surface sticky left-0 z-10 border-b" />
				{days.map((day) => (
					<div
						key={day}
						className={cn(
							"border-b border-l px-2 py-2 text-sm",
							day === todayKey ? "text-primary font-semibold" : "text-muted-foreground",
						)}
					>
						{formatDayDate(`${day}T12:00:00Z`, "UTC")}
					</div>
				))}
				<div className="relative" style={{ height: `${hours.length * ROW_REM}rem` }}>
					{hours.map((hour) => (
						<span
							key={hour}
							className="text-muted-foreground tabular absolute right-2 -translate-y-1/2 text-[0.6875rem]"
							style={{ top: top(hour * 60) }}
						>
							{hour > first ? `${String(hour).padStart(2, "0")}:00` : ""}
						</span>
					))}
				</div>
				{days.map((day) => {
					const daySessions = placed.filter((p) => p.day === day).sort((a, b) => a.start - b.start);
					const lanes: (typeof daySessions)[] = [];
					for (const s of daySessions) {
						const lane = lanes.find((l) => (l.at(-1)?.end ?? 0) <= s.start);
						if (lane) lane.push(s);
						else lanes.push([s]);
					}
					return (
						<div
							key={day}
							className={cn("relative border-l", day === todayKey && "bg-primary-soft/30")}
							style={{ height: `${hours.length * ROW_REM}rem` }}
						>
							{hours.map((hour) => (
								<span
									key={hour}
									aria-hidden
									className="bg-rule absolute inset-x-0 h-px"
									style={{ top: top(hour * 60) }}
								/>
							))}
							<ol aria-label={`Sessions on ${formatDayDate(`${day}T12:00:00Z`, "UTC")}`}>
								{lanes.flatMap((lane, index) =>
									lane.map((s) => (
										<li
											key={s.id}
											className="absolute px-0.5"
											style={{
												top: top(s.start),
												height: `calc(${top(s.end)} - ${top(s.start)})`,
												left: `${(index / lanes.length) * 100}%`,
												width: `${100 / lanes.length}%`,
											}}
										>
											<PlannerBlock
												href={`/app/sessions/${s.id}` as never}
												title={s.title}
												colour={s.groupColour}
												expected={s.expected}
												attended={s.attended}
												state={s.status}
												className="h-full min-h-0 items-start px-2 py-1"
												meta={
													s.status === "scheduled" || s.status === "cancelled"
														? formatTimeRange(s.startsAt, s.endsAt, timezone)
														: `${formatTime(s.startsAt, timezone)} · ${s.attended}/${s.expected}`
												}
											/>
										</li>
									)),
								)}
							</ol>
						</div>
					);
				})}
			</div>
			{sessions.length === 0 ? (
				<p className="text-muted-foreground border-t px-4 py-3 text-center text-sm">No sessions this week.</p>
			) : null}
		</div>
	);
}
