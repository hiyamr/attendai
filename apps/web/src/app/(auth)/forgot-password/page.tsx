"use client";

import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormAlert, TextField } from "@/components/auth/form-bits";
import { authClient } from "@/lib/auth-client";

const schema = z.object({ email: z.email("Enter a valid email address.") });

export default function ForgotPasswordPage() {
	const [sent, setSent] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: { email: "" },
	});

	return (
		<div className="space-y-7">
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Reset your password</h1>
				<p className="text-muted-foreground text-sm">
					Enter the email address on your account. If it matches, we will send a link to choose a new
					password.
				</p>
			</div>
			{sent ? (
				<FormAlert tone="success">
					If an account exists for that address, a reset link is on its way. The link expires in 30 minutes.
				</FormAlert>
			) : null}
			{error ? <FormAlert>{error}</FormAlert> : null}
			<form
				noValidate
				className="space-y-4"
				onSubmit={form.handleSubmit(async ({ email }) => {
					setError(null);
					const result = await authClient.requestPasswordReset({
						email,
						redirectTo: `${window.location.origin}/reset-password`,
					});
					if (result.error && result.error.status === 429) {
						setError("Too many requests. Wait a few minutes and try again.");
						return;
					}
					setSent(true);
				})}
			>
				<TextField
					label="Email"
					type="email"
					autoComplete="email"
					error={form.formState.errors.email?.message}
					{...form.register("email")}
				/>
				<Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
					{form.formState.isSubmitting ? <Spinner /> : null}
					Send reset link
				</Button>
			</form>
			<p className="text-muted-foreground text-sm">
				<Link href="/sign-in" className="text-primary font-medium underline-offset-4 hover:underline">
					Back to sign in
				</Link>
			</p>
		</div>
	);
}
