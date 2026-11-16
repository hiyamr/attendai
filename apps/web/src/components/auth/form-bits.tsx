"use client";

import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { cn } from "@attendai/ui/lib/utils";
import { Eye, EyeOff } from "lucide-react";
import { forwardRef, useId, useState } from "react";

type FieldProps = React.ComponentProps<"input"> & {
	label: React.ReactNode;
	error?: string;
	hint?: React.ReactNode;
	labelAction?: React.ReactNode;
};

export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
	{ label, error, hint, labelAction, className, id, type, ...props },
	ref,
) {
	const generated = useId();
	const inputId = id ?? generated;
	const [reveal, setReveal] = useState(false);
	const isPassword = type === "password";
	return (
		<div className={cn("space-y-1.5", className)}>
			<div className="flex items-baseline justify-between gap-3">
				<Label htmlFor={inputId}>{label}</Label>
				{labelAction}
			</div>
			<div className="relative">
				<Input
					ref={ref}
					id={inputId}
					type={isPassword && reveal ? "text" : type}
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
					className={cn("h-10", isPassword && "pr-10")}
					{...props}
				/>
				{isPassword ? (
					<button
						type="button"
						onClick={() => setReveal((value) => !value)}
						className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-md outline-none focus-visible:ring-2"
						aria-label={reveal ? "Hide password" : "Show password"}
					>
						{reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
					</button>
				) : null}
			</div>
			{error ? (
				<p id={`${inputId}-error`} className="text-destructive text-sm">
					{error}
				</p>
			) : hint ? (
				<p id={`${inputId}-hint`} className="text-muted-foreground text-xs">
					{hint}
				</p>
			) : null}
		</div>
	);
});

export function FormAlert({
	children,
	tone = "error",
}: {
	children: React.ReactNode;
	tone?: "error" | "success";
}) {
	return (
		<div
			role={tone === "error" ? "alert" : "status"}
			className={cn(
				"rounded-md border px-3 py-2.5 text-sm",
				tone === "error"
					? "border-destructive/30 bg-absent-soft text-destructive"
					: "border-present/30 bg-present-soft text-present",
			)}
		>
			{children}
		</div>
	);
}
