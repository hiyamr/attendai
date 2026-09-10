"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { CloudOff, MonitorSmartphone, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ButtonLink } from "@/components/app/button-link";
import { GroupSwatch } from "@/components/app/group";
import { Wordmark } from "@/components/brand";
import { formatDayDate, formatTimeRange, relativeTime } from "@/lib/format";
import { latestSnapshotScope, readSnapshot } from "@/lib/local-db";

type SessionRow = {
	id: string;
	title: string;
	startsAt: string;
	endsAt: string;
	status: string;
	groupName: string | null;
	groupColour: string | null;
	expected: number;
	attended: number;
};
type StudentRow = { id: string; code: string; name: string; groups: string[]; hasPin: boolean };

type Loaded = {
	organizationName: string;
	timezone: string;
	sessions: SessionRow[];
	students: StudentRow[];
	savedAt: number;
} | null;

/**
 * Shown by the service worker when an app page can't load without a connection.
 * It reads the copy of sessions and students the signed-in member's browser saved last time.
 */
export function OfflineView() {
	const [data, setData] = useState<Loaded | undefined>(undefined);
	const [online, setOnline] = useState(true);
	const [q, setQ] = useState("");

	useEffect(() => {
		setOnline(navigator.onLine);
		const update = () => setOnline(navigator.onLine);
		window.addEventListener("online", update);
		window.addEventListener("offline", update);
		void (async () => {
			try {
				const scope = await latestSnapshotScope();
				if (!scope) return setData(null);
				const [context, sessions, students] = await Promise.all([
					readSnapshot<{ organizationName: string; timezone: string }>("context", scope),
					readSnapshot<SessionRow[]>("sessions", scope),
					readSnapshot<StudentRow[]>("students", scope),
				]);
				if (!context || !sessions) return setData(null);
				setData({
					organizationName: context.data.organizationName,
					timezone: context.data.timezone,
					sessions: sessions.data,
					students: students?.data ?? [],
					savedAt: sessions.savedAt,
				});
			} catch {
				setData(null);
			}
		})();
		return () => {
			window.removeEventListener("online", update);
			window.removeEventListener("offline", update);
		};
	}, []);

	const students = useMemo(() => {
		const term = q.trim().toLowerCase();
		const list = data?.students ?? [];
		return term
			? list.filter((s) => s.name.toLowerCase().includes(term) || s.code.toLowerCase().includes(term))
			: list;
	}, [data, q]);

	return (
		<div className="min-h-svh">
			<header className="flex h-16 items-center justify-between px-5 sm:px-8">
				<Wordmark />
				<Button variant="outline" size="sm" onClick={() => window.location.reload()}>
					<RefreshCw />
					Try again
				</Button>
			</header>
			<main className="mx-auto max-w-4xl space-y-6 px-5 pb-16 sm:px-8">
				<div className="border-late/40 bg-late-soft flex gap-3 rounded-lg border p-4">
					<CloudOff className="text-late mt-0.5 size-5 shrink-0" aria-hidden />
					<div className="space-y-1 text-sm">
						<p className="font-medium">
							{online ? "AttendAI can't be reached right now." : "You're not connected to the internet."}
						</p>
						<p className="text-muted-foreground">
							Changes need a connection. You can still read the copy saved on this browser below, and the
							attendance kiosk keeps taking check-ins on its own device.
						</p>
					</div>
				</div>

				<div className="flex flex-wrap gap-2">
					<ButtonLink href="/kiosk">
						<MonitorSmartphone />
						Open the kiosk
					</ButtonLink>
				</div>

				{data === undefined ? null : data === null ? (
					<p className="text-muted-foreground text-sm">
						Nothing has been saved on this browser yet. Sign in while connected and the next week of sessions
						will be kept here for three days.
					</p>
				) : (
					<>
						<p className="text-muted-foreground text-sm">
							{data.organizationName}. Saved {relativeTime(data.savedAt)}. Attendance figures may have changed
							since.
						</p>
						<section className="bg-surface rounded-lg border">
							<h2 className="border-b px-4 py-3 text-[0.9375rem] font-semibold">Sessions</h2>
							{data.sessions.length === 0 ? (
								<p className="text-muted-foreground px-4 py-6 text-sm">No sessions were saved.</p>
							) : (
								<ul className="divide-y">
									{data.sessions.map((s) => (
										<li
											key={s.id}
											className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm"
										>
											<span className="text-muted-foreground tabular w-36">
												{formatDayDate(s.startsAt, data.timezone)},{" "}
												{formatTimeRange(s.startsAt, s.endsAt, data.timezone)}
											</span>
											<span className="flex min-w-0 flex-1 items-center gap-2">
												<GroupSwatch colour={s.groupColour} />
												<span className="truncate">{s.title}</span>
											</span>
											<span className="text-muted-foreground tabular">
												{s.status === "scheduled" ? `${s.expected} expected` : `${s.attended}/${s.expected}`}
											</span>
										</li>
									))}
								</ul>
							)}
						</section>
						<section className="bg-surface rounded-lg border">
							<div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
								<h2 className="text-[0.9375rem] font-semibold">Students</h2>
								<Input
									aria-label="Search students"
									placeholder="Search by name or code"
									value={q}
									onChange={(e) => setQ(e.target.value)}
									className="h-8 w-56"
								/>
							</div>
							<ul className="max-h-[28rem] divide-y overflow-y-auto">
								{students.map((s) => (
									<li key={s.id} className="flex flex-wrap items-center gap-x-4 px-4 py-2 text-sm">
										<span className="flex-1 font-medium">{s.name}</span>
										<span className="text-muted-foreground tabular">{s.code}</span>
										<span className="text-muted-foreground hidden w-48 truncate sm:block">
											{s.groups.join(", ")}
										</span>
									</li>
								))}
								{students.length === 0 ? (
									<li className="text-muted-foreground px-4 py-4 text-sm">No matches.</li>
								) : null}
							</ul>
						</section>
					</>
				)}
			</main>
		</div>
	);
}
