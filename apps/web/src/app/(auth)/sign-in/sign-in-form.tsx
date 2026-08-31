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
	email: z.email("Enter the email address you registered with."),
	password: z.string().min(1, "Enter your password."),
});

function safeNext(value: string | null) {
	return value?.startsWith("/") && !value.startsWith("//") ? value : "/app";
}

export function SignInForm() {
	const router = useRouter();
	const params = useSearchParams();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: { email: "", password: "" },
	});
	const reset = params.get("reset") === "1";

	return (
		<div className="space-y-7">
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Sign in</h1>
				<p className="text-muted-foreground text-sm">Welcome back. Sign in to your workspace.</p>
			</div>
			{reset ? (
				<FormAlert tone="success">Your password has been changed. Sign in with the new one.</FormAlert>
			) : null}
			{error ? <FormAlert>{error}</FormAlert> : null}
			<form
				noValidate
				className="space-y-4"
				onSubmit={form.handleSubmit(async (values) => {
					setError(null);
					const result = await authClient.signIn.email({ email: values.email, password: values.password });
					if (result.error) {
						setError(
							result.error.status === 429
								? "Too many attempts. Wait a minute and try again."
								: "That email and password do not match an account.",
						);
						return;
					}
					router.push(safeNext(params.get("next")) as never);
					router.refresh();
				})}
			>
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
					autoComplete="current-password"
					error={form.formState.errors.password?.message}
					labelAction={
						<Link href="/forgot-password" className="text-primary text-xs underline-offset-4 hover:underline">
							Forgotten password?
						</Link>
					}
					{...form.register("password")}
				/>
				<Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
					{form.formState.isSubmitting ? <Spinner /> : null}
					Sign in
				</Button>
			</form>
			<p className="text-muted-foreground text-sm">
				New to AttendAI?{" "}
				<Link href="/sign-up" className="text-primary font-medium underline-offset-4 hover:underline">
					Create an account
				</Link>
			</p>
		</div>
	);
}
