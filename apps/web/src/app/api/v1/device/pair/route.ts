import { pairRequestSchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { clientAddress, rateLimit } from "@/server/rate-limit";
import { pairDevice } from "@/server/services/devices";

export const POST = noStore(async (request) => {
	await rateLimit(`device-pair:${clientAddress(request)}`, 10, 15 * 60);
	const input = await parseBody(request, pairRequestSchema);
	const { response } = await pairDevice(input);
	return ok(response, { status: 201 });
});
