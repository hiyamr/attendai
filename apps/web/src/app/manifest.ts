import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "AttendAI",
		short_name: "AttendAI",
		description: "Attendance registers for tutors and training providers.",
		start_url: "/app",
		scope: "/",
		display: "standalone",
		background_color: "#f7f8f5",
		theme_color: "#f7f8f5",
		icons: [
			{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
			{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
			{ src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
			{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
		],
		shortcuts: [
			{ name: "Attendance kiosk", url: "/kiosk", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
			{ name: "Sessions", url: "/app/sessions" },
		],
	};
}
