import { ok, type Params, route } from "@/server/http";
import { requirePlatformAdmin } from "@/server/platform";
import { restoreOrganisation } from "@/server/services/platform-admin";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const actor = await requirePlatformAdmin();
	const { id } = await ctx.params;
	await restoreOrganisation(actor, id);
	return ok({ suspended: false });
});
