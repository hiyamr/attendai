import { beforeEach, describe, expect, it, vi } from "vitest";

// A layout's check doesn't protect its pages (Next streams page data even when the layout
// redirects), so each admin page must refuse on its own before loading anything.
vi.mock("@/server/platform", () => ({ requirePlatformAdminPage: vi.fn() }));
vi.mock("@/server/services/platform-admin", () => ({
	listOrganisations: vi.fn(),
	getOrganisationDetail: vi.fn(),
	platformHistory: vi.fn(),
}));

const { requirePlatformAdminPage } = await import("@/server/platform");
const services = await import("@/server/services/platform-admin");
const guard = vi.mocked(requirePlatformAdminPage);

const pages = [
	{
		name: "organisations",
		render: async () => (await import("@/app/admin/page")).default({ searchParams: Promise.resolve({}) }),
	},
	{ name: "activity", render: async () => (await import("@/app/admin/activity/page")).default() },
	{
		name: "organisation detail",
		render: async () =>
			(await import("@/app/admin/organisations/[id]/page")).default({
				params: Promise.resolve({ id: "org-1" }),
			}),
	},
];

beforeEach(() => vi.clearAllMocks());

describe.each(pages)("admin $name page", ({ render }) => {
	it("loads nothing when the visitor isn't a signed-in admin", async () => {
		guard.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
		await expect(render()).rejects.toThrow();
		expect(services.listOrganisations).not.toHaveBeenCalled();
		expect(services.getOrganisationDetail).not.toHaveBeenCalled();
		expect(services.platformHistory).not.toHaveBeenCalled();
	});

	it("loads nothing while the password check is pending", async () => {
		guard.mockResolvedValue(null);
		expect(await render()).toBeNull();
		expect(services.listOrganisations).not.toHaveBeenCalled();
		expect(services.getOrganisationDetail).not.toHaveBeenCalled();
		expect(services.platformHistory).not.toHaveBeenCalled();
	});
});
