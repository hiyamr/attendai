import { defineConfig, devices } from "@playwright/test";

const appUrl = process.env.E2E_BASE_URL ?? "http://localhost:3001";

export default defineConfig({
	testDir: "./e2e",
	outputDir: "./test-results",
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
	use: {
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "app",
			testMatch: /app\..*\.spec\.ts/,
			use: { ...devices["Desktop Chrome"], baseURL: appUrl },
		},
		{
			name: "offline",
			testMatch: /offline\.spec\.ts/,
			timeout: 12 * 60_000,
			use: { ...devices["Desktop Chrome"] },
		},
	],
});
