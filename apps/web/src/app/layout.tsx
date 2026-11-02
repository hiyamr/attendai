import type { Metadata, Viewport } from "next";

import "../index.css";
import Providers from "@/components/providers";
import PwaRegistration from "@/components/pwa-registration";

import { fontVariables } from "./brand-fonts";

export const metadata: Metadata = {
	title: {
		default: "AttendAI",
		template: "%s · AttendAI",
	},
	description:
		"Attendance registers for private tutors, tutoring centres and training providers. Students check in at a kiosk with a PIN, with a tutor, or with their face if they choose to.",
	applicationName: "AttendAI",
	icons: { icon: "/icon.svg", apple: "/apple-icon.png" },
};

export const viewport: Viewport = {
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#f7f8f5" },
		{ media: "(prefers-color-scheme: dark)", color: "#141917" },
	],
	width: "device-width",
	initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
	return (
		<html lang="en-GB" suppressHydrationWarning className={fontVariables}>
			{/* Browser extensions often add attributes to <body> before React loads; they are harmless. */}
			<body suppressHydrationWarning>
				<PwaRegistration />
				<Providers>{children}</Providers>
			</body>
		</html>
	);
}
