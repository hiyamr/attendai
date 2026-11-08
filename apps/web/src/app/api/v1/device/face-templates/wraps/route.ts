import { faceWrapsSchema } from "@attendai/shared/contracts/device";

import { noStore, ok, parseBody } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { authenticateDevice } from "@/server/services/devices";
import { uploadFaceWraps } from "@/server/services/face-sharing";

export const POST = noStore(async (request) => {
	const target = await authenticateDevice(request);
	await rateLimit(`device-face-wraps:${target.id}`, 60, 60);
	const input = await parseBody(request, faceWrapsSchema);
	return ok(await uploadFaceWraps(target, input));
});
