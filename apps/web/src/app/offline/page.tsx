import type { Metadata } from "next";

import { OfflineView } from "./offline-view";

export const metadata: Metadata = { title: "No connection", robots: { index: false } };

export default function OfflinePage() {
	return <OfflineView />;
}
