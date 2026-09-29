"use client";

import { useEffect } from "react";

/**
 * Registers the service worker in production builds only. Next.js reloads development pages in a loop
 * whenever a service worker controls them, so in development any worker left from an earlier visit is
 * removed instead. Offline behaviour is tested against a production build (`pnpm --filter web test:e2e`).
 */
export default function PwaRegistration() {
	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		if (process.env.NODE_ENV === "development") {
			void removeServiceWorkers();
			return;
		}
		navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
	}, []);

	return null;
}

async function removeServiceWorkers() {
	const registrations = await navigator.serviceWorker.getRegistrations();
	await Promise.all(registrations.map((registration) => registration.unregister()));
	if ("caches" in window) {
		const keys = await caches.keys();
		await Promise.all(
			keys
				.filter((key) => key.startsWith("attendai-") || key.startsWith("bts-pwa-"))
				.map((key) => caches.delete(key)),
		);
	}
}
