import { cn } from "@attendai/ui/lib/utils";

export const GROUP_COLOURS = ["moss", "clay", "ink", "ochre", "plum", "slate"] as const;
export type GroupColour = (typeof GROUP_COLOURS)[number];

export const GROUP_COLOUR_LABELS: Record<GroupColour, string> = {
	moss: "Moss",
	clay: "Clay",
	ink: "Ink",
	ochre: "Ochre",
	plum: "Plum",
	slate: "Slate",
};

export function groupVar(colour: string | null | undefined): string {
	const value = GROUP_COLOURS.includes(colour as GroupColour) ? colour : "slate";
	return `var(--group-${value})`;
}

export function GroupSwatch({
	colour,
	className,
}: {
	colour: string | null | undefined;
	className?: string;
}) {
	return (
		<span
			aria-hidden
			className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)}
			style={{ background: groupVar(colour) }}
		/>
	);
}

export function GroupTag({
	name,
	colour,
	className,
}: {
	name: string;
	colour: string | null;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-6 max-w-[14rem] items-center gap-1.5 truncate rounded-[5px] border px-1.5 text-xs",
				className,
			)}
			style={{
				borderColor: `color-mix(in oklch, ${groupVar(colour)} 35%, transparent)`,
				background: `color-mix(in oklch, ${groupVar(colour)} 9%, transparent)`,
			}}
		>
			<GroupSwatch colour={colour} className="size-2" />
			<span className="truncate">{name}</span>
		</span>
	);
}
