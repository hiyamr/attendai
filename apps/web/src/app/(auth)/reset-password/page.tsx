"use client";

import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { FormAlert, TextField } from "@/components/auth/form-bits";
import { authClient } from "@/lib/auth-client";

const schema = z
	.object({
		password: z.string().min(10, "Use at least 10 characters.").max(128),
		confirm: z.string(),
	})
	.refine((v) => v.password === v.confirm, { message: "The passwords do not match.", path: ["confirm"] });

function ResetForm() {
	const params = useSearchParams();
	const router = useRouter();
	const token = params.get("token");
	const [error, setError] = useState<string | null>(
		params.get("error") ? "This reset link has expired or was already used." : null,
	);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: { password: "", confirm: "" },
	});

	if (!token) {
		return (
			<div className="space-y-5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Link not valid</h1>
				<FormAlert>{error ?? "This reset link is incomplete. Request a new one."}</FormAlert>
				<Link
					href="/forgot-password"
					className="text-primary text-sm font-medium underline-offset-4 hover:underline"
				>
					Request a new link
				</Link>
			</div>
		);
	}

	return (
		<div className="space-y-7">
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Choose a new password</h1>
				<p className="text-muted-foreground text-sm">
					Other devices signed in to your account will be signed out.
				</p>
			</div>
			{error ? <FormAlert>{error}</FormAlert> : null}
			<form
				noValidate
				className="space-y-4"
				onSubmit={form.handleSubmit(async ({ password }) => {
					setError(null);
					const result = await authClient.resetPassword({ newPassword: password, token });
					if (result.error) {
						setError("This reset link has expired or was already used. Request a new one.");
						return;
					}
					router.push("/sign-in?reset=1");
				})}
			>
				<TextField
					label="New password"
					type="password"
					autoComplete="new-password"
					error={form.formState.errors.password?.message}
					{...form.register("password")}
				/>
				<TextField
					label="Confirm new password"
					type="password"
					autoComplete="new-password"
					error={form.formState.errors.confirm?.message}
					{...form.register("confirm")}
				/>
				<Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
					{form.formState.isSubmitting ? <Spinner /> : null}
					Change password
				</Button>
			</form>
		</div>
	);
}

export default function ResetPasswordPage() {
	return (
		<Suspense>
			<ResetForm />
		</Suspense>
	);
}
