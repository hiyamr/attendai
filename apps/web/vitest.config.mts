import { generateKeyPairSync } from "node:crypto";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const testDatabaseUrl =
	process.env.TEST_DATABASE_URL ?? "postgres://postgres:password@localhost:5432/attendai_test";

const signingKey = generateKeyPairSync("ed25519")
	.privateKey.export({ format: "der", type: "pkcs8" })
	.toString("base64");

export default defineConfig({
	resolve: {
		alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	test: {
		environment: "node",
		projects: [
			{ extends: true, test: { name: "unit", include: ["test/unit/**/*.test.ts"] } },
			{
				extends: true,
				test: {
					name: "integration",
					include: ["test/integration/**/*.test.ts"],
					globalSetup: ["./test/integration/global-setup.ts"],
					setupFiles: ["./test/integration/setup.ts"],
					fileParallelism: false,
					testTimeout: 30_000,
					hookTimeout: 60_000,
					env: {
						NODE_ENV: "test",
						DATABASE_URL: testDatabaseUrl,
						BETTER_AUTH_SECRET: "integration-test-secret-not-for-production-use",
						BETTER_AUTH_URL: "http://localhost:3001",
						DEVICE_SIGNING_KEY: signingKey,
					},
				},
			},
		],
	},
});
