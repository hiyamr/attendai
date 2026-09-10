"use client";

import { cn } from "@attendai/ui/lib/utils";
import { Delete } from "lucide-react";
import { useEffect } from "react";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"] as const;

/** Large touch keypad that also accepts the physical keyboard. */
export function Keypad({
	value,
	onChange,
	onSubmit,
	maxLength,
	masked,
	label,
	submitLabel,
	allowLetters,
}: {
	value: string;
	onChange: (value: string) => void;
	onSubmit: () => void;
	maxLength: number;
	masked?: boolean;
	label: string;
	submitLabel: string;
	allowLetters?: boolean;
}) {
	useEffect(() => {
		function onKey(event: KeyboardEvent) {
			if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
			if (/^[0-9]$/.test(event.key) || (allowLetters && /^[a-zA-Z-]$/.test(event.key))) {
				if (value.length < maxLength) onChange(value + event.key.toUpperCase());
				event.preventDefault();
			} else if (event.key === "Backspace") {
				onChange(value.slice(0, -1));
				event.preventDefault();
			} else if (event.key === "Enter" && value.length > 0) {
				onSubmit();
				event.preventDefault();
			} else if (event.key === "Escape") {
				onChange("");
			}
		}
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [value, onChange, onSubmit, maxLength, allowLetters]);

	return (
		<div className="mx-auto flex w-full max-w-[22rem] flex-col gap-4">
			<output
				aria-label={label}
				aria-live="polite"
				className="border-border-strong bg-surface tabular flex h-[clamp(3.5rem,9vh,4.5rem)] items-center justify-center rounded-lg border-2 text-[clamp(1.75rem,5vh,2.5rem)] font-semibold tracking-[0.18em]"
			>
				{value ? (
					masked ? (
						"•".repeat(value.length)
					) : (
						value
					)
				) : (
					<span className="text-muted-foreground text-base font-normal tracking-normal">{label}</span>
				)}
			</output>
			<div className="grid grid-cols-3 gap-2.5">
				{KEYS.map((key) => (
					<button
						key={key}
						type="button"
						onClick={() => {
							if (key === "clear") onChange("");
							else if (key === "back") onChange(value.slice(0, -1));
							else if (value.length < maxLength) onChange(value + key);
						}}
						aria-label={key === "back" ? "Delete last digit" : key === "clear" ? "Clear" : key}
						className={cn(
							"bg-surface tabular active:bg-muted focus-visible:ring-ring h-[clamp(3.25rem,9vh,4.5rem)] rounded-lg border text-[clamp(1.35rem,3.6vh,1.75rem)] font-semibold transition-[background-color,transform] duration-100 outline-none select-none focus-visible:ring-2 active:scale-[0.97]",
							(key === "clear" || key === "back") && "text-muted-foreground text-base font-medium",
						)}
					>
						{key === "back" ? <Delete className="mx-auto size-6" /> : key === "clear" ? "Clear" : key}
					</button>
				))}
			</div>
			<button
				type="button"
				disabled={value.length === 0}
				onClick={onSubmit}
				className="bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:ring-ring h-[clamp(3.5rem,9vh,4.5rem)] rounded-lg text-lg font-semibold transition-[background-color,transform] duration-100 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:opacity-40"
			>
				{submitLabel}
			</button>
		</div>
	);
}
