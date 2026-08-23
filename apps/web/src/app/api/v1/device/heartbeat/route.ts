import { heartbeatSchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { authenticateDevice, heartbeat } from "@/server/services/devices";

export const POST = noStore(async (request) => {
	const target = await authenticateDevice(request);
	await rateLimit(`device-heartbeat:${target.id}`, 60, 60);
	const input = await parseBody(request, heartbeatSchema);
	return ok(await heartbeat(target, input));
});
