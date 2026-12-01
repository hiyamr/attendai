"use client";

import { useEffect, useState } from "react";

/** The current time in ms, refreshed every `intervalMs` while it is not null. */
export function useNow(intervalMs: number | null) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (intervalMs === null) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
		return () => window.clearInterval(timer);
	}, [intervalMs]);
	return now;
}
