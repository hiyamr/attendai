"use client";

import { Checkbox } from "@attendai/ui/components/checkbox";
import { cn } from "@attendai/ui/lib/utils";
import { useId } from "react";

import { groupVar } from "@/components/app/group";

export type GroupOption = { id: string; name: string; colour: string };

/** Multi-select of groups as tickable tags. */
export function GroupChecklist({
	groups,
	value,
	onChange,
	invalid,
	describedBy,
}: {
	groups: GroupOption[];
	value: string[];
	onChange: (value: string[]) => void;
	invalid?: boolean;
	describedBy?: string;
}) {
	const baseId = useId();
	if (!groups.length) {
		return <p className="text-muted-foreground text-sm">There are no active groups yet.</p>;
	}
	return (
		<fieldset
			className="flex flex-wrap gap-2"
			aria-invalid={invalid || undefined}
			aria-describedby={describedBy}
		>
			<legend className="sr-only">Groups</legend>
			{groups.map((group) => {
				const checked = value.includes(group.id);
				return (
					<label
						key={group.id}
						htmlFor={`${baseId}-${group.id}`}
						className={cn(
							"bg-surface has-[:focus-visible]:ring-ring inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm transition-colors has-[:focus-visible]:ring-2",
							checked ? "border-foreground/40" : "border-border-strong hover:bg-muted",
							invalid && !checked && "border-destructive/50",
						)}
						style={
							checked
								? { background: `color-mix(in oklch, ${groupVar(group.colour)} 10%, transparent)` }
								: undefined
						}
					>
						<Checkbox
							id={`${baseId}-${group.id}`}
							checked={checked}
							onCheckedChange={(next) =>
								onChange(next ? [...value, group.id] : value.filter((id) => id !== group.id))
							}
						/>
						<span
							aria-hidden
							className="size-2.5 rounded-[3px]"
							style={{ background: groupVar(group.colour) }}
						/>
						{group.name}
					</label>
				);
			})}
		</fieldset>
	);
}
