"use client";

import {
	Area,
	AreaChart,
	Bar,
	BarChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";

type TrendPoint = {
	day: string;
	rate: number | null;
	expected: number;
	present: number;
	late: number;
	excused?: number;
};

const axisTick = { fill: "var(--muted-foreground)", fontSize: 11 };

function dayLabel(day: string) {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1)).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	});
}

function weekStart(day: string) {
	const [y, m, d] = day.split("-").map(Number);
	const date = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1));
	const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
	return new Date(date.getTime() - (weekday - 1) * 86_400_000).toISOString().slice(0, 10);
}

/** Groups daily figures into Monday-based weeks so short-term noise doesn't hide the trend. */
function byWeek(data: TrendPoint[]) {
	const weeks = new Map<string, { expected: number; present: number; late: number; excused: number }>();
	for (const point of data) {
		const key = weekStart(point.day);
		const week = weeks.get(key) ?? { expected: 0, present: 0, late: 0, excused: 0 };
		week.expected += point.expected;
		week.present += point.present;
		week.late += point.late;
		week.excused += point.excused ?? 0;
		weeks.set(key, week);
	}
	return [...weeks.entries()]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([day, w]) => {
			const countable = w.expected - w.excused;
			const rate = countable > 0 ? (w.present + w.late) / countable : null;
			return { day, ...w, rate };
		});
}

export function AttendanceTrendChart({ data, height = 200 }: { data: TrendPoint[]; height?: number }) {
	const points = byWeek(data)
		.filter((d) => d.rate !== null)
		.map((d) => ({
			...d,
			label: `w/c ${dayLabel(d.day)}`,
			tick: dayLabel(d.day),
			percent: Math.round((d.rate ?? 0) * 1000) / 10,
		}));
	if (points.length < 2) {
		return (
			<div className="text-muted-foreground flex items-center justify-center text-sm" style={{ height }}>
				A trend appears after a couple of weeks of sessions.
			</div>
		);
	}
	const min = Math.max(0, Math.floor(Math.min(...points.map((p) => p.percent)) / 10) * 10 - 10);
	return (
		<div style={{ height }} role="img" aria-label="Attendance rate per week">
			<ResponsiveContainer width="100%" height="100%">
				<AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
					<CartesianGrid vertical={false} stroke="var(--rule)" />
					<XAxis dataKey="tick" tick={axisTick} tickLine={false} axisLine={false} minTickGap={16} />
					<YAxis
						domain={[min, 100]}
						tick={axisTick}
						tickLine={false}
						axisLine={false}
						tickFormatter={(v: number) => `${v}%`}
						width={42}
					/>
					<Tooltip
						cursor={{ stroke: "var(--border-strong)" }}
						content={({ active, payload }) => {
							const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
							if (!active || !point) return null;
							return (
								<div className="bg-popover shadow-pop rounded-md border px-2.5 py-2 text-xs">
									<p className="font-medium">{point.label}</p>
									<p className="text-muted-foreground tabular">
										{point.percent}% attended, {point.present + point.late} of{" "}
										{point.expected - point.excused}
									</p>
								</div>
							);
						}}
					/>
					<Area
						type="linear"
						dataKey="percent"
						stroke="var(--status-present)"
						strokeWidth={2}
						fill="var(--status-present)"
						fillOpacity={0.08}
						isAnimationActive={false}
						dot={{ r: 2.5, strokeWidth: 0, fill: "var(--status-present)" }}
						activeDot={{ r: 4, strokeWidth: 0, fill: "var(--status-present)" }}
					/>
				</AreaChart>
			</ResponsiveContainer>
		</div>
	);
}

export type CompareRow = { name: string; colour: string; rate: number | null; late: number; absent: number };

export function WeekdayChart({
	data,
}: {
	data: { weekday: number; absent: number; late: number; expected: number }[];
}) {
	const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
	const rows = data.map((d) => ({
		label: names[d.weekday - 1] ?? "",
		absent: d.expected ? Math.round((d.absent / d.expected) * 1000) / 10 : 0,
		late: d.expected ? Math.round((d.late / d.expected) * 1000) / 10 : 0,
	}));
	if (!rows.length) {
		return <p className="text-muted-foreground py-10 text-center text-sm">No sessions in this range.</p>;
	}
	return (
		<div style={{ height: 200 }} role="img" aria-label="Absence and late arrival rate by weekday">
			<ResponsiveContainer width="100%" height="100%">
				<BarChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barGap={2}>
					<CartesianGrid vertical={false} stroke="var(--rule)" />
					<XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
					<YAxis
						tick={axisTick}
						tickLine={false}
						axisLine={false}
						tickFormatter={(v: number) => `${v}%`}
						width={42}
					/>
					<Tooltip
						cursor={{ fill: "var(--muted)" }}
						content={({ active, payload, label }) => {
							if (!active || !payload?.length) return null;
							return (
								<div className="bg-popover shadow-pop rounded-md border px-2.5 py-2 text-xs">
									<p className="font-medium">{label}</p>
									{payload.map((p) => (
										<p key={String(p.dataKey)} className="text-muted-foreground tabular">
											{p.dataKey === "absent" ? "Absent" : "Late"}: {String(p.value)}%
										</p>
									))}
								</div>
							);
						}}
					/>
					<Bar
						dataKey="absent"
						fill="var(--status-absent)"
						radius={[3, 3, 0, 0]}
						maxBarSize={18}
						isAnimationActive={false}
					/>
					<Bar
						dataKey="late"
						fill="var(--status-late)"
						radius={[3, 3, 0, 0]}
						maxBarSize={18}
						isAnimationActive={false}
					/>
				</BarChart>
			</ResponsiveContainer>
		</div>
	);
}
