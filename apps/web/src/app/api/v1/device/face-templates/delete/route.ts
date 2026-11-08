import { faceTemplateDeleteSchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { authenticateDevice } from "@/server/services/devices";
import { deleteFaceTemplatesFromDevice } from "@/server/services/face-sharing";

export const POST = noStore(async (request) => {
	const target = await authenticateDevice(request);
	await rateLimit(`device-face-delete:${target.id}`, 120, 60);
	const input = await parseBody(request, faceTemplateDeleteSchema);
	return ok(await deleteFaceTemplatesFromDevice(target, input));
});
