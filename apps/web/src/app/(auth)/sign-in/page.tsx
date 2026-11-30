import type { Metadata } from "next";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
	searchParams,
}: {
	searchParams: Promise<{ reset?: string | string[]; next?: string | string[] }>;
}) {
	const { reset, next } = await searchParams;
	return <SignInForm reset={reset === "1"} next={typeof next === "string" ? next : null} />;
}
