"use client";

import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Switch } from "@attendai/ui/components/switch";
import { cn } from "@attendai/ui/lib/utils";
import { useId, useMemo } from "react";

import { GROUP_COLOUR_LABELS, GROUP_COLOURS, type GroupColour, groupVar } from "./group";

export function FieldShell({
	label,
	htmlFor,
	error,
	hint,
	children,
	className,
}: {
	label: React.ReactNode;
	htmlFor?: string;
	error?: string;
	hint?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("space-y-1.5", className)}>
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{error ? (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			) : hint ? (
				<p className="text-muted-foreground text-xs">{hint}</p>
			) : null}
		</div>
	);
}

export function TimezoneSelect({
	value,
	onChange,
	id,
}: {
	value: string;
	onChange: (value: string) => void;
	id?: string;
}) {
	const zones = useMemo(() => {
		const list =
			typeof Intl.supportedValuesOf === "function"
				? Intl.supportedValuesOf("timeZone")
				: ["Europe/London", "UTC"];
		return list.includes(value) ? list : [value, ...list];
	}, [value]);
	return (
		<NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} className="w-full">
			{zones.map((zone) => (
				<NativeSelectOption key={zone} value={zone}>
					{zone.replaceAll("_", " ")}
				</NativeSelectOption>
			))}
		</NativeSelect>
	);
}

const WEEKDAYS = [
	{ value: 1, short: "Mon", long: "Monday" },
	{ value: 2, short: "Tue", long: "Tuesday" },
	{ value: 3, short: "Wed", long: "Wednesday" },
	{ value: 4, short: "Thu", long: "Thursday" },
	{ value: 5, short: "Fri", long: "Friday" },
	{ value: 6, short: "Sat", long: "Saturday" },
	{ value: 7, short: "Sun", long: "Sunday" },
];

export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (value: number[]) => void }) {
	return (
		<fieldset className="flex flex-wrap gap-1.5">
			<legend className="sr-only">Days of the week</legend>
			{WEEKDAYS.map((day) => {
				const selected = value.includes(day.value);
				return (
					<button
						key={day.value}
						type="button"
						aria-pressed={selected}
						aria-label={day.long}
						onClick={() =>
							onChange(selected ? value.filter((d) => d !== day.value) : [...value, day.value].sort())
						}
						className={cn(
							"focus-visible:ring-ring h-9 min-w-12 rounded-md border px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2",
							selected
								? "border-primary bg-primary text-primary-foreground"
								: "border-border-strong bg-surface hover:bg-muted",
						)}
					>
						{day.short}
					</button>
				);
			})}
		</fieldset>
	);
}

export function ColourPicker({
	value,
	onChange,
}: {
	value: GroupColour;
	onChange: (value: GroupColour) => void;
}) {
	const name = useId();
	return (
		<fieldset className="flex flex-wrap gap-2">
			<legend className="sr-only">Colour</legend>
			{GROUP_COLOURS.map((colour) => (
				<label
					key={colour}
					className={cn(
						"bg-surface has-[:focus-visible]:ring-ring relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm has-[:focus-visible]:ring-2",
						value === colour ? "border-foreground/60" : "border-border-strong hover:bg-muted",
					)}
				>
					<input
						type="radio"
						name={name}
						value={colour}
						checked={value === colour}
						onChange={() => onChange(colour)}
						className="sr-only"
					/>
					<span aria-hidden className="size-3.5 rounded-[3px]" style={{ background: groupVar(colour) }} />
					{GROUP_COLOUR_LABELS[colour]}
				</label>
			))}
		</fieldset>
	);
}

export function ToggleRow({
	title,
	description,
	checked,
	onCheckedChange,
	disabled,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	checked: boolean;
	onCheckedChange: (value: boolean) => void;
	disabled?: boolean;
}) {
	const id = useId();
	return (
		<div className="flex items-start justify-between gap-6 py-3">
			<div className="min-w-0 space-y-0.5">
				<Label htmlFor={id} className="text-sm font-medium">
					{title}
				</Label>
				{description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
			</div>
			<Switch
				id={id}
				checked={checked}
				onCheckedChange={onCheckedChange}
				disabled={disabled}
				className="mt-0.5"
			/>
		</div>
	);
}

export function MinutesInput({
	id,
	value,
	onChange,
	min = 0,
	max = 480,
}: {
	id?: string;
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
}) {
	return (
		<div className="border-input bg-surface focus-within:border-ring focus-within:ring-ring/40 flex h-9 w-36 items-center overflow-hidden rounded-md border focus-within:ring-2">
			<input
				id={id}
				type="number"
				inputMode="numeric"
				min={min}
				max={max}
				value={Number.isFinite(value) ? value : ""}
				onChange={(e) => onChange(Number(e.target.value))}
				className="tabular h-full w-full min-w-0 bg-transparent px-2.5 text-base outline-none md:text-sm"
			/>
			<span className="text-muted-foreground pr-2.5 text-sm">min</span>
		</div>
	);
}
