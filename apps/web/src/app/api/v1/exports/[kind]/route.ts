import { z } from "zod";

import { requireMember } from "@/server/context";
import { csvResponse, notFound, type Params, route } from "@/server/http";
import { EXPORT_KINDS, exportCsv } from "@/server/services/exports";

const kindSchema = z.enum(EXPORT_KINDS);

export const GET = route(async (request, ctx: Params<"kind">) => {
	const member = await requireMember("data.export");
	const parsed = kindSchema.safeParse((await ctx.params).kind);
	if (!parsed.success) throw notFound("Export");
	const kind = parsed.data;
	const includeArchived = new URL(request.url).searchParams.get("includeArchived") !== "false";
	const { filename, csv } = await exportCsv(member, kind, { includeArchived });
	return csvResponse(filename, csv);
});
