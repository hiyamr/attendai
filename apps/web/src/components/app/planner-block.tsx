import { cn } from "@attendai/ui/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";

import { groupVar } from "./group";

/**
 * The planner's magnet block: one session on the board. Its fill shows how many expected
 * attendees have checked in; an unstarted session is drawn with a dashed edge.
 */
export function PlannerBlock({
	title,
	meta,
	colour,
	expected,
	attended,
	state,
	href,
	className,
	children,
	style,
}: {
	title: string;
	meta?: React.ReactNode;
	colour: string | null;
	expected: number;
	attended: number;
	state: "scheduled" | "active" | "completed" | "cancelled";
	href?: ComponentProps<typeof Link>["href"];
	className?: string;
	children?: React.ReactNode;
	style?: React.CSSProperties;
}) {
	const tone = groupVar(colour);
	const fill = expected > 0 ? Math.min(1, attended / expected) : 0;
	const body = (
		<>
			{state !== "cancelled" && (
				<span
					aria-hidden
					className="absolute inset-y-0 left-0 origin-left transition-[width] duration-700 ease-[var(--ease-out)]"
					style={{
						width: `${fill * 100}%`,
						background: `color-mix(in oklch, ${tone} ${state === "completed" ? 14 : 20}%, transparent)`,
					}}
				/>
			)}
			<span className="relative flex min-w-0 flex-col gap-0.5">
				<span
					className={cn(
						"truncate text-sm leading-tight font-medium",
						state === "cancelled" && "text-muted-foreground line-through",
					)}
				>
					{title}
				</span>
				{meta ? <span className="text-muted-foreground tabular truncate text-xs">{meta}</span> : null}
				{children}
			</span>
		</>
	);
	const classes = cn(
		"group/block bg-surface focus-visible:ring-ring relative flex min-h-12 overflow-hidden rounded-md border px-2.5 py-2 text-left transition-[border-color,background-color] outline-none focus-visible:ring-2",
		(state === "scheduled" || state === "cancelled") && "border-dashed",
		href && "hover:bg-muted/60",
		className,
	);
	const blockStyle = {
		borderColor: `color-mix(in oklch, ${tone} ${state === "active" ? 70 : 38}%, transparent)`,
		boxShadow:
			state === "active" ? `inset 0 0 0 1px color-mix(in oklch, ${tone} 45%, transparent)` : undefined,
		...style,
	};
	if (href) {
		return (
			<Link href={href} className={classes} style={blockStyle}>
				{body}
			</Link>
		);
	}
	return (
		<div className={classes} style={blockStyle}>
			{body}
		</div>
	);
}
