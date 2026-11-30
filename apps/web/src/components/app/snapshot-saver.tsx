"use client";

import { useEffect } from "react";

import { api } from "@/lib/api";
import { saveSnapshot } from "@/lib/local-db";

import { useOrg } from "./org-context";

const REFRESH_MS = 10 * 60_000;
// The server's largest page size.
const PAGE_SIZE = 100;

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

type StudentRow = { id: string; code: string; name: string; groups: { name: string }[]; hasPin: boolean };

async function activeStudents() {
	const all: StudentRow[] = [];
	for (let page = 1; ; page++) {
		const { items } = await api<{ items: StudentRow[] }>(
			`/students?pageSize=${PAGE_SIZE}&status=active&page=${page}`,
		);
		all.push(...items);
		if (items.length < PAGE_SIZE) return all;
	}
}

/**
 * Keeps a small read-only copy of upcoming sessions and the student list for the offline view.
 * Only names, codes and group names are stored; notes, emails and attendance history are not.
 */
export function SnapshotSaver() {
	const { organizationId, userId, timezone, organizationName } = useOrg();

	useEffect(() => {
		let cancelled = false;
		async function refresh() {
			if (!navigator.onLine || typeof indexedDB === "undefined") return;
			const now = Date.now();
			try {
				const [sessions, students] = await Promise.all([
					api<SessionRow[]>(
						`/sessions?from=${encodeURIComponent(new Date(now - 86_400_000).toISOString())}&to=${encodeURIComponent(new Date(now + 7 * 86_400_000).toISOString())}`,
					),
					activeStudents(),
				]);
				if (cancelled) return;
				const scope = { organizationId, userId };
				await saveSnapshot("context", scope, { organizationName, timezone });
				await saveSnapshot(
					"sessions",
					scope,
					sessions.map((s) => ({
						id: s.id,
						title: s.title,
						startsAt: s.startsAt,
						endsAt: s.endsAt,
						status: s.status,
						groupName: s.groupName,
						groupColour: s.groupColour,
						expected: s.expected,
						attended: s.attended,
					})),
				);
				await saveSnapshot(
					"students",
					scope,
					students.map((s) => ({
						id: s.id,
						code: s.code,
						name: s.name,
						groups: s.groups.map((g) => g.name),
						hasPin: s.hasPin,
					})),
				);
			} catch {
				// Offline or the request failed: the previous snapshot stays in place.
			}
		}
		void refresh();
		const timer = window.setInterval(refresh, REFRESH_MS);
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [organizationId, userId, timezone, organizationName]);

	return null;
}
