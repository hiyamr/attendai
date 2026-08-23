import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { createPairingCode, pairingCodeSchema } from "@/server/services/devices";

export const POST = route(async (request) => {
	const member = await requireMember("devices.manage");
	await rateLimit(`pairing-code:${member.userId}`, 20, 15 * 60);
	const input = await parseBody(request, pairingCodeSchema);
	return ok(await createPairingCode(member, input), { status: 201 });
});
