import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	type BrowserContext,
	chromium,
	expect,
	type Page,
	request as playwrightRequest,
	test,
} from "@playwright/test";

import { NetProxy } from "./support/net-proxy";
import { ManagedProcess, repoRoot, runSync, uvPath, waitForUrl } from "./support/processes";
import { createWorkspace } from "./support/workspace";

/*
 * Offline behaviour, tested with real processes:
 * - a production build of the web app on :3101
 * - the real attendance service on :8765, reaching the web app only through a TCP proxy on :3102
 * The "internet" is cut by killing the web server and closing the proxy. Browser to loopback traffic
 * (kiosk to attendance service) keeps working, which is what happens when Wi-Fi drops in a classroom.
 * Playwright's offline emulation is not used because it would also cut loopback requests.
 */

const WEB_PORT = 3101;
const PROXY_PORT = 3102;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const VISION_URL = "http://127.0.0.1:8765";
const E2E_DB = "attendai_e2e";
const DATABASE_URL = `postgres://postgres:password@localhost:5432/${E2E_DB}`;
const webDir = join(repoRoot, "apps", "web");
const visionDir = join(repoRoot, "services", "vision");

test.describe.configure({ mode: "serial" });

let proxy: NetProxy;
let web: ManagedProcess;
let vision: ManagedProcess;
let profileDir: string;
let context: BrowserContext | null = null;

async function startWeb() {
	web.start();
	await waitForUrl(`${WEB_URL}/kiosk`, 90_000, (status) => status === 200);
}

async function startVision() {
	vision.start();
	await waitForUrl(`${VISION_URL}/health`, 90_000, (status) => status === 200);
}

async function openKiosk(): Promise<Page> {
	context = await chromium.launchPersistentContext(profileDir, { viewport: { width: 1280, height: 800 } });
	const page = context.pages()[0] ?? (await context.newPage());
	await page.goto(`${WEB_URL}/kiosk`);
	return page;
}

async function checkInWithPin(page: Page, code: string, pin: string, expectedName: string) {
	await page.getByRole("button", { name: "Check in with my PIN" }).click();
	await page.keyboard.type(code);
	await page.getByRole("button", { name: "Continue", exact: true }).click();
	await page.keyboard.type(pin);
	await page.getByRole("button", { name: "Check in", exact: true }).click();
	await expect(page.getByText(`Welcome, ${expectedName}`)).toBeVisible({ timeout: 15_000 });
	await page.getByText(`Welcome, ${expectedName}`).click();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible();
}

test.beforeAll(async () => {
	test.setTimeout(5 * 60_000);
	if (!existsSync(join(webDir, ".next", "BUILD_ID"))) {
		throw new Error("Build the web app first: pnpm --filter web build");
	}
	runSync(
		"docker",
		[
			"exec",
			"attendai-postgres",
			"psql",
			"-U",
			"postgres",
			"-c",
			`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`,
		],
		repoRoot,
		{},
	);
	runSync(
		"docker",
		["exec", "attendai-postgres", "psql", "-U", "postgres", "-c", `CREATE DATABASE ${E2E_DB}`],
		repoRoot,
		{},
	);
	runSync("pnpm", ["--filter", "@attendai/db", "db:migrate"], repoRoot, { DATABASE_URL });

	profileDir = mkdtempSync(join(tmpdir(), "attendai-kiosk-profile-"));
	const dataDir = mkdtempSync(join(tmpdir(), "attendai-vision-data-"));
	proxy = new NetProxy(PROXY_PORT, WEB_PORT);
	await proxy.start();
	web = new ManagedProcess("web", "pnpm", ["exec", "next", "start", "--port", String(WEB_PORT)], {
		cwd: webDir,
		env: { BETTER_AUTH_URL: WEB_URL, DATABASE_URL, NODE_ENV: "production" },
	});
	vision = new ManagedProcess("vision", uvPath(), ["run", "attendai-vision", "serve"], {
		cwd: visionDir,
		env: {
			ATTENDAI_SERVER_URL: `http://127.0.0.1:${PROXY_PORT}`,
			ATTENDAI_DATA_DIR: dataDir,
			ATTENDAI_ALLOWED_ORIGINS: WEB_URL,
		},
	});
	await startWeb();
	await startVision();
});

test.afterAll(async () => {
	await context?.close().catch(() => undefined);
	web?.stop();
	vision?.stop();
	await proxy?.stop();
});

test("kiosk keeps taking check-ins without a connection and syncs each one exactly once", async () => {
	const apiContext = await playwrightRequest.newContext();
	const workspace = await createWorkspace(apiContext, WEB_URL);
	const [maya, tom, priya] = workspace.students;
	if (!maya || !tom || !priya) throw new Error("students missing");

	// 1. Pair the kiosk while online and let the service worker cache the kiosk.
	let page = await openKiosk();
	await page.getByLabel("Pairing code").fill(workspace.pairingCode);
	await page.getByLabel("Device name").fill("E2E laptop");
	await page.getByLabel("Device passphrase").fill("correct horse battery");
	await page.getByLabel("Repeat passphrase").fill("correct horse battery");
	await page.getByRole("button", { name: "Pair device" }).click();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible({ timeout: 60_000 });
	await expect
		.poll(
			() =>
				page.evaluate(async () =>
					Boolean((await navigator.serviceWorker.ready) && navigator.serviceWorker.controller),
				),
			{
				timeout: 30_000,
			},
		)
		.toBe(true);
	await page.reload();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible({ timeout: 30_000 });

	// 2. One check-in while online.
	await checkInWithPin(page, maya.code, maya.pin, "Maya O.");

	// Staff tools need each person's own passphrase every time. The shared device passphrase
	// doesn't open them.
	await page.getByRole("button", { name: "Staff" }).click();
	await expect(page.getByRole("heading", { name: "Staff only" })).toBeVisible();
	await page.getByLabel("Kiosk ID").fill(workspace.staffCode);
	await page.getByLabel("Passphrase", { exact: true }).fill("correct horse battery");
	await page.getByRole("button", { name: "Open staff tools" }).click();
	await expect(page.getByText("That staff ID and passphrase don't match.")).toBeVisible();
	await page.getByLabel("Passphrase", { exact: true }).fill(workspace.staffPassphrase);
	await page.getByRole("button", { name: "Open staff tools" }).click();
	await expect(page.getByText("Signed in as Erin Owner.")).toBeVisible();
	await expect(page.getByRole("button", { name: /Face enrolment/ })).toBeVisible();
	await page.getByRole("button", { name: "Done" }).click();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible();
	await page.getByRole("button", { name: "Staff" }).click();
	await expect(page.getByRole("heading", { name: "Staff only" })).toBeVisible();
	await page.getByRole("button", { name: "Cancel" }).click();

	// 3. Cut the internet: stop the web server and close the proxy.
	web.stop();
	proxy.setMode("down");
	await page.reload();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible({ timeout: 30_000 });
	await checkInWithPin(page, tom.code, tom.pin, "Tom H.");
	await expect(page.getByTitle(/waiting to sync/)).toBeVisible({ timeout: 20_000 });

	// 4. Close the browser completely and open it again, still offline.
	await context?.close();
	page = await openKiosk();
	await expect(page.getByRole("button", { name: "Check in with my PIN" })).toBeVisible({ timeout: 30_000 });
	await expect(page.getByTitle(/waiting to sync/)).toBeVisible({ timeout: 20_000 });

	// 5. Restart the attendance service. Its unlock tokens live only in memory, so staff unlock
	// the kiosk again; the queued check-ins must still be there.
	vision.stop();
	await expect
		.poll(
			async () => {
				try {
					await fetch(`${VISION_URL}/health`);
					return "up";
				} catch {
					return "down";
				}
			},
			{ timeout: 30_000 },
		)
		.toBe("down");
	await startVision();
	await page.reload();
	await expect(page.getByRole("heading", { name: "Unlock the kiosk" })).toBeVisible({ timeout: 30_000 });
	await page.getByLabel("Device passphrase").fill("correct horse battery");
	await page.getByRole("button", { name: "Unlock" }).click();
	await expect(page.getByTitle(/waiting to sync/)).toBeVisible({ timeout: 30_000 });
	await expect(page.getByTitle(/^Offline\./)).toBeVisible({ timeout: 30_000 });

	// 6. Bring the server back but drop its replies, so the device can't tell its upload worked.
	proxy.setMode("drop-responses");
	await startWeb();
	await checkInWithPin(page, priya.code, priya.pin, "Priya S.");
	await expect
		.poll(
			async () => {
				const detail = await workspace.api<{ attendees: { studentId: string; status: string | null }[] }>(
					"GET",
					`/sessions/${workspace.session.id}`,
				);
				return detail.attendees.find((a) => a.studentId === tom.id)?.status ?? null;
			},
			{ timeout: 4 * 60_000, intervals: [3000] },
		)
		.not.toBeNull();

	// 7. Restore the connection. The device retries and the server must not double count.
	proxy.setMode("pass");
	await expect(page.getByTitle(/waiting to sync/)).toBeHidden({ timeout: 6 * 60_000 });

	const detail = await workspace.api<{
		attendees: { studentId: string; status: string | null; recordId: string | null }[];
	}>("GET", `/sessions/${workspace.session.id}`);
	for (const student of [maya, tom, priya]) {
		const attendee = detail.attendees.find((a) => a.studentId === student.id);
		expect(attendee?.status, `${student.name} should be recorded`).toMatch(/present|late/);
		const history = await workspace.api<{ events: unknown[] }>(
			"GET",
			`/attendance/records/${attendee?.recordId}`,
		);
		expect(history.events, `${student.name} should have exactly one device event`).toHaveLength(1);
	}
	await apiContext.dispose();
});
