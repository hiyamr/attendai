"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the server component on an interval while the tab is visible, e.g. during a live session. */
export function AutoRefresh({
	intervalMs = 20_000,
	enabled = true,
}: {
	intervalMs?: number;
	enabled?: boolean;
}) {
	const router = useRouter();
	useEffect(() => {
		if (!enabled) return;
		const timer = window.setInterval(() => {
			if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
		}, intervalMs);
		return () => window.clearInterval(timer);
	}, [router, intervalMs, enabled]);
	return null;
}
