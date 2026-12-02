import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshDatabase, ManagedProcess, repoRoot, runSync, waitForUrl } from "./support/processes";

/*
 * Starts the production build against its own seeded database (attendai_e2e_app), so the accounts it
 * creates never reach the development database. Set E2E_BASE_URL to test a running server instead.
 * It uses :3001 because the build inlines BETTER_AUTH_URL, and sign-in refuses any other origin.
 */

const APP_PORT = 3001;
const webDir = join(repoRoot, "apps", "web");
let web: ManagedProcess | null = null;

test.beforeAll(async () => {
	if (process.env.E2E_BASE_URL) return;
	test.setTimeout(3 * 60_000);
	if (!existsSync(join(webDir, ".next", "BUILD_ID"))) {
		throw new Error("Build the web app first: pnpm --filter web build");
	}
	const free = await new Promise<boolean>((resolve) => {
		const probe = createServer()
			.once("error", () => resolve(false))
			.listen(APP_PORT, () => probe.close(() => resolve(true)));
	});
	if (!free) throw new Error(`Port ${APP_PORT} is in use. Stop pnpm dev first, or set E2E_BASE_URL.`);
	const DATABASE_URL = freshDatabase("attendai_e2e_app");
	runSync("pnpm", ["--filter", "web", "db:seed"], repoRoot, {
		DATABASE_URL,
		DEV_SEED_PASSWORD: OWNER.password,
	});
	const url = `http://localhost:${APP_PORT}`;
	web = new ManagedProcess("web", "pnpm", ["exec", "next", "start", "--port", String(APP_PORT)], {
		cwd: webDir,
		env: { BETTER_AUTH_URL: url, DATABASE_URL, NODE_ENV: "production" },
	});
	web.start();
	await waitForUrl(`${url}/sign-in`, 90_000, (status) => status === 200);
});

test.afterAll(() => web?.stop());

const OWNER = {
	email: "owner@northfield.test",
	password: process.env.DEV_SEED_PASSWORD ?? "attendai-demo-2026",
};

async function signIn(page: Page, account = OWNER) {
	await page.goto("/sign-in");
	await page.getByLabel("Email").fill(account.email);
	await page.getByLabel("Password", { exact: true }).fill(account.password);
	await page.getByRole("button", { name: "Sign in" }).click();
	await page.waitForURL(/\/app/);
}

const PUBLIC_PAGES = [
	"/",
	"/features",
	"/how-it-works",
	"/hardware",
	"/privacy",
	"/faq",
	"/sign-in",
	"/sign-up",
];
const APP_PAGES = [
	"/app",
	"/app/sessions",
	"/app/students",
	"/app/groups",
	"/app/attendance",
	"/app/reports",
	"/app/devices",
	"/app/settings/profile",
	"/app/settings/attendance",
];

test.describe("accessibility", () => {
	for (const path of PUBLIC_PAGES) {
		test(`no serious axe violations on ${path}`, async ({ page }) => {
			await page.goto(path);
			const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
			const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
			expect(serious.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
		});
	}

	test("no serious axe violations in the signed-in app", async ({ page }) => {
		await signIn(page);
		for (const path of APP_PAGES) {
			await page.goto(path);
			await page.waitForLoadState("networkidle");
			const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
			const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
			expect(serious.map((v) => `${path} ${v.id}: ${v.nodes.length}`)).toEqual([]);
		}
	});
});

test.describe("responsive layout", () => {
	test.use({ viewport: { width: 375, height: 812 } });

	test("public pages don't scroll sideways on a phone", async ({ page }) => {
		for (const path of PUBLIC_PAGES) {
			await page.goto(path);
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
			expect(overflow, path).toBeLessThanOrEqual(1);
		}
	});

	test("app pages don't scroll sideways on a phone", async ({ page }) => {
		await signIn(page);
		for (const path of APP_PAGES) {
			await page.goto(path);
			await page.waitForLoadState("networkidle");
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
			expect(overflow, path).toBeLessThanOrEqual(1);
		}
	});
});

test("signing in shows the dashboard and wrong passwords are refused", async ({ page }) => {
	await page.goto("/sign-in");
	await page.getByLabel("Email").fill(OWNER.email);
	await page.getByLabel("Password", { exact: true }).fill("not-the-password");
	await page.getByRole("button", { name: "Sign in" }).click();
	await expect(page.getByText("That email and password do not match an account.")).toBeVisible();
	await signIn(page);
	await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
	await page.goto("/app/students");
	await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Fstudents/);
});

test("a new account can set up a workspace through onboarding", async ({ page }) => {
	const email = `new-${Date.now()}@e2e.test`;
	await page.goto("/sign-up");
	await page.getByLabel("Your name").fill("Robin Tester");
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("a-long-enough-password");
	await page.getByRole("button", { name: "Create account" }).click();
	await page.waitForURL(/\/onboarding/);

	await page.getByLabel("Organisation name").fill("Robin's Tutoring");
	await page.getByRole("button", { name: "Create workspace" }).click();
	await expect(page.getByRole("heading", { name: "Attendance rules" })).toBeVisible({ timeout: 20_000 });
	await page.getByRole("button", { name: "Save and continue" }).click();

	await expect(page.getByRole("heading", { name: "Create your first group" })).toBeVisible();
	await page.getByLabel("Group name").fill("Thursday Maths");
	await page.getByRole("button", { name: "Thursday" }).click();
	await page.getByRole("button", { name: "Create group" }).click();

	await expect(page.getByRole("heading", { name: "Add your students" })).toBeVisible();
	await page.getByLabel("Given name, row 1").fill("Alex");
	await page.getByLabel("Family name, row 1").fill("Morgan");
	await page.getByRole("button", { name: "Add 1 student" }).click();

	await expect(page.getByRole("heading", { name: /Connect this laptop/ })).toBeVisible();
	await page.getByRole("button", { name: "Skip for now" }).click();
	await expect(page.getByRole("heading", { name: "Take attendance for the first time" })).toBeVisible();
	await page.getByRole("button", { name: "Start a session now" }).click();
	await page.waitForURL(/\/app\/sessions\//);
	await expect(page.getByText("Alex Morgan")).toBeVisible();

	const marks = page.getByRole("group", { name: "Mark Alex Morgan" });
	await marks.getByRole("button", { name: "Present" }).click();
	await expect(marks.getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
	await marks.getByRole("button", { name: "Absent" }).click();
	await expect(page.getByRole("dialog")).toContainText("Correct attendance");
	await page.getByLabel("Reason").fill("Left before the register was taken");
	await page.getByRole("button", { name: "Save correction" }).click();
	await expect(page.getByRole("dialog")).toBeHidden();
	await expect(page.getByText(/set by Robin Tester/)).toBeVisible();
});

test("theme can be switched from the user menu", async ({ page }) => {
	await signIn(page);
	await page
		.getByRole("button", { name: /Eleanor Hughes/ })
		.first()
		.click();
	await page.getByRole("menuitemradio", { name: "Dark" }).click();
	await expect(page.locator("html")).toHaveClass(/dark/);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("menu")).toBeHidden();
	await page
		.getByRole("button", { name: /Eleanor Hughes/ })
		.first()
		.click();
	const light = page.getByRole("menuitemradio", { name: "Light" });
	await expect(light).toBeVisible();
	await light.click({ timeout: 10_000 });
	await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("the kiosk explains what to do when the attendance service isn't running", async ({ page }) => {
	await page.route("http://127.0.0.1:8765/**", (route) => route.abort("connectionrefused"));
	await page.goto("/kiosk");
	await expect(page.getByRole("heading", { name: "The attendance service isn't running" })).toBeVisible({
		timeout: 15_000,
	});
	await expect(page.getByText("pnpm dev:vision")).toBeVisible();
});
