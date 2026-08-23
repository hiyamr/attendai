import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { importStudents } from "@/server/services/students";

const importSchema = z.object({
	csv: z.string().min(1, "Choose a CSV file.").max(2_000_000, "The file is too large."),
	groupId: z.string().min(1).optional(),
	commit: z.boolean().default(false),
});

export const POST = route(async (request) => {
	const member = await requireMember("students.import");
	const input = await parseBody(request, importSchema);
	return ok(await importStudents(member, input));
});
