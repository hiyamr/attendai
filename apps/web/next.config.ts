import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";

const withVarlock = varlockNextConfigPlugin();

import type { NextConfig } from "next";

import { withPwa } from "./pwa.config";

const nextConfig: NextConfig = {
	typedRoutes: true,
	reactCompiler: true,
	// Let the dev server's live reload work when the app is opened as 127.0.0.1 instead of localhost.
	allowedDevOrigins: ["127.0.0.1"],
	logging: {
		// Forwarded browser logs are source-mapped by the dev compiler, which bumps the live-reload
		// version on every page load and makes freshly loaded pages reload themselves repeatedly.
		browserToTerminal: false,
	},
	experimental: {
		// When on, Next writes browser console output to .next/dev/logs, and its file watcher treats each
		// write as a change, reloading open pages in a loop.
		mcpServer: false,
		// On by default in Next 16.4: React's server debug info is streamed over the live-reload
		// socket. Here each stream made Turbopack rebuild and order a full reload, so every page
		// reloaded itself as soon as it connected, forever.
		reactDebugChannel: false,
		// forbidden() renders the Access denied page for pages a role can't open.
		authInterrupts: true,
	},
};

export default withVarlock(withPwa(nextConfig));
