import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { ONBOARDING_STEPS, updateOnboarding } from "@/server/services/organisation";

const onboardingSchema = z.object({
	complete: z.enum(ONBOARDING_STEPS).optional(),
	skip: z.enum(ONBOARDING_STEPS).optional(),
	dismiss: z.boolean().optional(),
	reopen: z.boolean().optional(),
});

export const POST = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, onboardingSchema);
	return ok(await updateOnboarding(member, input));
});
