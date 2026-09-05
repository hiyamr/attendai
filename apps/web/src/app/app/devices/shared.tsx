"use client";

import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { cn } from "@attendai/ui/lib/utils";
import { useEffect, useState } from "react";

import { GroupSwatch } from "@/components/app/group";
import type { listDevices } from "@/server/services/devices";
import type { groupOptions } from "@/server/services/groups";

export type DeviceRow = Awaited<ReturnType<typeof listDevices>>[number];
export type GroupOption = Awaited<ReturnType<typeof groupOptions>>[number];

/** Ticks once a second while `active`, for countdowns. */
export function useNow(active: boolean) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!active) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [active]);
	return now;
}

export function formatCountdown(ms: number) {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const minutes = Math.floor(total / 60);
	const seconds = total % 60;
	return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function GroupChecklist({
	groups,
	value,
	onChange,
	disabled,
}: {
	groups: GroupOption[];
	value: string[];
	onChange: (value: string[]) => void;
	disabled?: boolean;
}) {
	const allSelected = groups.length > 0 && groups.every((g) => value.includes(g.id));
	if (groups.length === 0) {
		return (
			<p className="text-muted-foreground rounded-md border border-dashed px-3 py-2.5 text-sm">
				You have no groups yet. You can still pair the device and choose it when you create a session.
			</p>
		);
	}
	return (
		<fieldset className="space-y-2" disabled={disabled}>
			<div className="flex items-center justify-between gap-3">
				<legend className="text-sm font-medium">Groups</legend>
				<button
					type="button"
					onClick={() => onChange(allSelected ? [] : groups.map((g) => g.id))}
					className="text-primary focus-visible:ring-ring rounded-sm text-xs underline-offset-4 outline-none hover:underline focus-visible:ring-2"
				>
					{allSelected ? "Clear all" : "Select all"}
				</button>
			</div>
			<ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
				{groups.map((g) => {
					const checked = value.includes(g.id);
					return (
						<li key={g.id}>
							<Label className="hover:bg-muted/60 flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm font-normal">
								<Checkbox
									checked={checked}
									onCheckedChange={(next) =>
										onChange(next ? [...value, g.id] : value.filter((existing) => existing !== g.id))
									}
								/>
								<GroupSwatch colour={g.colour} />
								<span className="truncate">{g.name}</span>
							</Label>
						</li>
					);
				})}
			</ul>
			<p className="text-muted-foreground text-xs">
				The device gets the timetable and students for these groups. Sessions you assign to it directly are
				included too.
			</p>
		</fieldset>
	);
}

export function CodeDisplay({ code, expired }: { code: string; expired: boolean }) {
	return (
		<output
			aria-label={`Code ${code.split("").join(" ")}`}
			className={cn(
				"tabular block w-full rounded-lg border px-4 py-4 text-center text-[2rem] leading-none font-semibold tracking-[0.14em] sm:text-[2.5rem]",
				expired
					? "text-muted-foreground border-dashed line-through decoration-2"
					: "border-primary/40 bg-primary-soft text-primary",
			)}
		>
			{code}
		</output>
	);
}

export function StepList({ steps }: { steps: React.ReactNode[] }) {
	return (
		<ol className="space-y-3 text-sm">
			{steps.map((step, index) => (
				<li key={index} className="flex gap-3">
					<span className="tabular grid size-6 shrink-0 place-items-center rounded-[5px] border text-xs font-medium">
						{index + 1}
					</span>
					<div className="min-w-0 pt-0.5">{step}</div>
				</li>
			))}
		</ol>
	);
}
