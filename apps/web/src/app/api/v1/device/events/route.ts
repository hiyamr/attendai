import { eventBatchSchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { authenticateDevice, ingestEvents } from "@/server/services/devices";

export const POST = noStore(async (request) => {
	const target = await authenticateDevice(request);
	await rateLimit(`device-events:${target.id}`, 120, 60);
	const { events } = await parseBody(request, eventBatchSchema);
	return ok({ results: await ingestEvents(target, events) });
});
