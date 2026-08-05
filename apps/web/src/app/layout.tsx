import type { Metadata } from "next";

import "../index.css";
import Providers from "@/components/providers";
import PwaRegistration from "@/components/pwa-registration";

export const metadata: Metadata = {
	title: "AttendAI",
	description: "Offline-first attendance for tutors and training providers.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
	return (
		<html lang="en-GB" suppressHydrationWarning>
			<body className="antialiased">
				<PwaRegistration />
				<Providers>{children}</Providers>
			</body>
		</html>
	);
}
