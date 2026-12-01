"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { Printer } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SelectFilter, useSetParams } from "../../_list/controls";

const PRESETS = [
	{ value: "30d", label: "Last 30 days" },
	{ value: "90d", label: "This term (90 days)" },
	{ value: "12m", label: "Last 12 months" },
	{ value: "custom", label: "Custom" },
];

// Both messages sit on "to" so the form shows one at a time, as it always has.
const customSchema = z.object({ from: z.string(), to: z.string() }).superRefine((v, ctx) => {
	if (!v.from || !v.to) ctx.addIssue({ code: "custom", path: ["to"], message: "Choose both dates." });
	else if (v.to < v.from)
		ctx.addIssue({
			code: "custom",
			path: ["to"],
			message: "The end date must be on or after the start date.",
		});
});

export function ReportFilters({
	range,
	from,
	to,
	groups,
}: {
	range: string;
	from: string;
	to: string;
	groups: { id: string; name: string }[];
}) {
	const { hrefWith, set } = useSetParams();
	const ids = { from: useId(), to: useId() };
	const [showCustom, setShowCustom] = useState(range === "custom");
	const form = useForm<z.infer<typeof customSchema>>({
		resolver: zodResolver(customSchema),
		defaultValues: { from, to },
	});
	const customFrom = useWatch({ control: form.control, name: "from" });
	const error = form.formState.errors.to?.message;

	return (
		<div className="no-print space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<nav aria-label="Date range" className="bg-surface flex flex-wrap gap-1 rounded-md border p-0.5">
					{PRESETS.map((preset) => {
						const current = preset.value === "custom" ? showCustom : !showCustom && range === preset.value;
						if (preset.value === "custom") {
							return (
								<button
									key={preset.value}
									type="button"
									aria-pressed={current}
									onClick={() => setShowCustom(true)}
									className={cn(
										"focus-visible:ring-ring h-8 rounded-[5px] px-2.5 text-sm outline-none focus-visible:ring-2",
										current ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
									)}
								>
									{preset.label}
								</button>
							);
						}
						return (
							<Link
								key={preset.value}
								href={
									hrefWith({
										range: preset.value === "30d" ? null : preset.value,
										from: null,
										to: null,
									}) as never
								}
								onClick={() => setShowCustom(false)}
								aria-current={current ? "true" : undefined}
								scroll={false}
								className={cn(
									"focus-visible:ring-ring inline-flex h-8 items-center rounded-[5px] px-2.5 text-sm outline-none focus-visible:ring-2",
									current ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
								)}
							>
								{preset.label}
							</Link>
						);
					})}
				</nav>
				<SelectFilter
					param="groupId"
					label="Group"
					allLabel="All groups"
					options={groups.map((g) => ({ value: g.id, label: g.name }))}
					className="w-full sm:w-52"
				/>
				<Button variant="outline" className="sm:ml-auto" onClick={() => window.print()}>
					<Printer />
					Print
				</Button>
			</div>
			{showCustom ? (
				<form
					className="bg-surface flex flex-wrap items-end gap-3 rounded-lg border px-3 py-3"
					onSubmit={form.handleSubmit((values) => set({ range: "custom", ...values }))}
				>
					<div className="space-y-1.5">
						<Label htmlFor={ids.from}>From</Label>
						<Input id={ids.from} type="date" className="tabular w-44" {...form.register("from")} />
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={ids.to}>To</Label>
						<Input
							id={ids.to}
							type="date"
							min={customFrom}
							className="tabular w-44"
							{...form.register("to")}
						/>
					</div>
					<Button type="submit" variant="secondary">
						Show report
					</Button>
					{error ? (
						<p role="alert" className="text-destructive w-full text-sm">
							{error}
						</p>
					) : null}
				</form>
			) : null}
		</div>
	);
}
