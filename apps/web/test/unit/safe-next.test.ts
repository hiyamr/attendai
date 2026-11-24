import { describe, expect, it } from "vitest";

import { safeNext } from "@/lib/safe-next";

const origin = "https://attendai.example";

describe("safeNext", () => {
	it("keeps paths on this site", () => {
		expect(safeNext("/invitations/abc?x=1#top", origin)).toBe("/invitations/abc?x=1#top");
		expect(safeNext(`${origin}/app/sessions`, origin)).toBe("/app/sessions");
	});

	it("falls back to the dashboard for anything else", () => {
		for (const value of [
			null,
			"",
			"//evil.example",
			"/\\evil.example",
			"/.//evil.example",
			"/a/..//evil.example",
			"/%2e//evil.example",
			"/./\\evil.example",
			"https://evil.example/app",
			"javascript:alert(1)",
			"http://[",
		]) {
			expect(safeNext(value, origin)).toBe("/app");
		}
	});
});
