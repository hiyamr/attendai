import type { Metadata } from "next";

import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({
	searchParams,
}: {
	searchParams: Promise<{ invitation?: string | string[]; email?: string | string[] }>;
}) {
	const { invitation, email } = await searchParams;
	return (
		<SignUpForm
			invitation={typeof invitation === "string" ? invitation : null}
			email={typeof email === "string" ? email : ""}
		/>
	);
}
