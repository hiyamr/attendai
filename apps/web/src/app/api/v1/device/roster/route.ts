import { noStore, ok } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { authenticateDevice, buildRoster } from "@/server/services/devices";

function matchesEtag(header: string | null, version: string): boolean {
	if (!header) return false;
	return header
		.split(",")
		.map((tag) => tag.trim().replace(/^W\//, ""))
		.some((tag) => tag === "*" || tag === `"${version}"`);
}

export const GET = noStore(async (request) => {
	const target = await authenticateDevice(request);
	await rateLimit(`device-roster:${target.id}`, 120, 60);
	const { jws, version } = await buildRoster(target);
	const etag = `"${version}"`;
	if (matchesEtag(request.headers.get("if-none-match"), version)) {
		return new Response(null, { status: 304, headers: { ETag: etag } });
	}
	return ok({ bundle: jws }, { headers: { ETag: etag } });
});
