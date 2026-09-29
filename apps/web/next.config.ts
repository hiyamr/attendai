import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";

const withVarlock = varlockNextConfigPlugin();

import type { NextConfig } from "next";

import { withPwa } from "./pwa.config";

const nextConfig: NextConfig = {
	typedRoutes: true,
	reactCompiler: true,
	experimental: {
		// When on, Next writes browser console output to .next/dev/logs, and its file watcher treats each
		// write as a change, reloading open pages in a loop.
		mcpServer: false,
	},
};

export default withVarlock(withPwa(nextConfig));
