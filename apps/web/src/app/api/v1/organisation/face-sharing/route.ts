import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { faceSharingSchema, setFaceSharing } from "@/server/services/face-sharing";

export const PUT = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, faceSharingSchema);
	await setFaceSharing(member, input);
	return ok({ enabled: input.enabled });
});
