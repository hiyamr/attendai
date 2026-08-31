"use client";

import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormAlert, TextField } from "@/components/auth/form-bits";
import { authClient } from "@/lib/auth-client";

const schema = z.object({
	name: z.string().trim().min(1, "Enter your name.").max(80),
	email: z.email("Enter a valid email address."),
	password: z.string().min(10, "Use at least 10 characters.").max(128, "Use 128 characters or fewer."),
});

export function SignUpForm() {
	const router = useRouter();
	const params = useSearchParams();
	const invitation = params.get("invitation");
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: { name: "", email: params.get("email") ?? "", password: "" },
	});

	return (
		<div className="space-y-7">
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Create your account</h1>
				<p className="text-muted-foreground text-sm">
					{invitation
						? "Create an account to accept your invitation."
						: "You will set up your workspace next. It takes about five minutes."}
				</p>
			</div>
			{error ? <FormAlert>{error}</FormAlert> : null}
			<form
				noValidate
				className="space-y-4"
				onSubmit={form.handleSubmit(async (values) => {
					setError(null);
					const result = await authClient.signUp.email({
						name: values.name,
						email: values.email,
						password: values.password,
					});
					if (result.error) {
						setError(
							result.error.code === "USER_ALREADY_EXISTS" || result.error.status === 422
								? "An account with this email already exists. Sign in instead."
								: result.error.status === 429
									? "Too many attempts. Wait a minute and try again."
									: (result.error.message ?? "Your account could not be created."),
						);
						return;
					}
					router.push(invitation ? `/invitations/${invitation}` : "/onboarding");
					router.refresh();
				})}
			>
				<TextField
					label="Your name"
					autoComplete="name"
					error={form.formState.errors.name?.message}
					{...form.register("name")}
				/>
				<TextField
					label="Email"
					type="email"
					autoComplete="email"
					inputMode="email"
					error={form.formState.errors.email?.message}
					{...form.register("email")}
				/>
				<TextField
					label="Password"
					type="password"
					autoComplete="new-password"
					hint="At least 10 characters. A short phrase is easier to remember."
					error={form.formState.errors.password?.message}
					{...form.register("password")}
				/>
				<Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
					{form.formState.isSubmitting ? <Spinner /> : null}
					Create account
				</Button>
			</form>
			<p className="text-muted-foreground text-sm">
				Already have an account?{" "}
				<Link href="/sign-in" className="text-primary font-medium underline-offset-4 hover:underline">
					Sign in
				</Link>
			</p>
		</div>
	);
}
