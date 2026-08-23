import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { listDevices } from "@/server/services/devices";

export const GET = route(async () => {
	const member = await requireMember("devices.read");
	return ok(await listDevices(member));
});
