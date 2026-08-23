import { requireUser } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { getPreferences, preferencesSchema, updatePreferences } from "@/server/services/organisation";

export const GET = route(async () => {
	const user = await requireUser();
	return ok(await getPreferences(user.id));
});

export const PATCH = route(async (request) => {
	const user = await requireUser();
	const input = await parseBody(request, preferencesSchema);
	return ok(await updatePreferences(user.id, input));
});
