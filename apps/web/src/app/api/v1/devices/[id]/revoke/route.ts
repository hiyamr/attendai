import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { revokeDevice } from "@/server/services/devices";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("devices.manage");
	const { id } = await ctx.params;
	await revokeDevice(member, id);
	return ok({ status: "revoked" });
});
