/** Where to go after signing in: only a page on this site, so a crafted link cannot send people elsewhere. */
export function safeNext(value: string | null, origin: string) {
	if (!value) return "/app";
	try {
		const url = new URL(value, origin);
		// "/.//evil.example" resolves on this origin but leaves the path "//evil.example", which the
		// router then treats as another site.
		if (url.origin !== origin || url.pathname.startsWith("//")) return "/app";
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return "/app";
	}
}
