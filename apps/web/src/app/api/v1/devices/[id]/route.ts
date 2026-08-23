import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { deviceUpdateSchema, updateDevice } from "@/server/services/devices";

export const PATCH = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("devices.manage");
	const { id } = await ctx.params;
	const input = await parseBody(request, deviceUpdateSchema);
	await updateDevice(member, id, input);
	return ok({ updated: true });
});
