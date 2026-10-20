import { ok, type Params, route } from "@/server/http";
import { requirePlatformAdmin } from "@/server/platform";
import { revokeDeviceAsAdmin } from "@/server/services/platform-admin";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const actor = await requirePlatformAdmin();
	const { id } = await ctx.params;
	await revokeDeviceAsAdmin(actor, id);
	return ok({ revoked: true });
});
