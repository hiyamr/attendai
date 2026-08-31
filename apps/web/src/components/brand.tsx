import { cn } from "@attendai/ui/lib/utils";

export function BrandMark({ className, title }: { className?: string; title?: string }) {
	return (
		<svg
			viewBox="0 0 32 32"
			className={cn("size-7 shrink-0", className)}
			role={title ? "img" : undefined}
			aria-hidden={title ? undefined : true}
			aria-label={title}
		>
			<rect width="32" height="32" rx="8" className="fill-primary" />
			<path d="M6 10.5h20M6 21.5h20" className="stroke-primary-foreground/25" strokeWidth="1.25" />
			<rect x="6.5" y="13.25" width="19" height="5.5" rx="2" className="fill-primary-foreground" />
			<path
				d="m10.25 16 1.75 1.6 3.4-3.2"
				fill="none"
				className="stroke-primary"
				strokeWidth="1.6"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

export function Wordmark({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-2 text-[1.0625rem] font-semibold tracking-[-0.02em]",
				className,
			)}
		>
			<BrandMark />
			<span>AttendAI</span>
		</span>
	);
}
