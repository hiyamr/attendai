import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/**
 * Optimistic redirect only: real authentication and authorisation happen in the service layer.
 */
export function proxy(request: NextRequest) {
	const signedIn = Boolean(getSessionCookie(request));
	const { pathname, search } = request.nextUrl;

	if (!signedIn && (pathname.startsWith("/app") || pathname.startsWith("/onboarding"))) {
		const url = new URL("/sign-in", request.url);
		url.searchParams.set("next", `${pathname}${search}`);
		return NextResponse.redirect(url);
	}
	if (signedIn && (pathname === "/sign-in" || pathname === "/sign-up")) {
		return NextResponse.redirect(new URL("/app", request.url));
	}
	return NextResponse.next();
}

export const config = {
	matcher: ["/app/:path*", "/onboarding/:path*", "/sign-in", "/sign-up"],
};
