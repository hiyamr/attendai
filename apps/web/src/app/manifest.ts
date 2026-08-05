import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "AttendAI",
		short_name: "AttendAI",
		description: "Offline-first attendance for tutors and training providers.",
		start_url: "/",
		display: "standalone",
		background_color: "#ffffff",
		theme_color: "#ffffff",
	};
}
