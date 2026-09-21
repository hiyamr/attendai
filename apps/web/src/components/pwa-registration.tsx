"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** Registers the service worker and offers a reload when a new version is ready. */
export default function PwaRegistration() {
	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		if (process.env.NODE_ENV === "development" && !window.location.search.includes("sw=1")) {
			const stored = window.localStorage?.getItem("attendai-sw");
			if (stored !== "on") return;
		}
		let refreshing = false;
		const hadController = Boolean(navigator.serviceWorker.controller);
		navigator.serviceWorker.addEventListener("controllerchange", () => {
			// The first install taking control is not an update; reloading then would interrupt the page.
			if (refreshing || !hadController) return;
			refreshing = true;
			window.location.reload();
		});
		navigator.serviceWorker
			.register("/sw.js", { scope: "/", updateViaCache: "none" })
			.then((registration) => {
				const offer = (worker: ServiceWorker) =>
					toast("A new version of AttendAI is ready", {
						duration: Number.POSITIVE_INFINITY,
						action: { label: "Reload", onClick: () => worker.postMessage("SKIP_WAITING") },
					});
				if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
				registration.addEventListener("updatefound", () => {
					const worker = registration.installing;
					worker?.addEventListener("statechange", () => {
						if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
					});
				});
			})
			.catch(() => undefined);
	}, []);

	return null;
}
