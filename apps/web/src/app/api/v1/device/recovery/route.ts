import { recoverySchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { clientAddress, rateLimit } from "@/server/rate-limit";
import { recoverEvents } from "@/server/services/devices";

export const POST = noStore(async (request) => {
	await rateLimit(`device-recovery:${clientAddress(request)}`, 10, 15 * 60);
	const input = await parseBody(request, recoverySchema);
	return ok(await recoverEvents(input));
});
