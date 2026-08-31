"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

/** Applies the theme saved on the account once per browser session, so it follows the member between devices. */
export function ThemeSync({ theme }: { theme: string }) {
	const { setTheme } = useTheme();
	useEffect(() => {
		try {
			if (window.sessionStorage.getItem("attendai-theme-synced") === theme) return;
			window.sessionStorage.setItem("attendai-theme-synced", theme);
		} catch {
			// Storage can be unavailable in private windows; applying the theme still works.
		}
		setTheme(theme);
	}, [theme, setTheme]);
	return null;
}
