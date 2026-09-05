"use client";

import { RadioGroup, RadioGroupItem } from "@attendai/ui/components/radio-group";
import { cn } from "@attendai/ui/lib/utils";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api, errorMessage } from "@/lib/api";

import { Panel } from "../_components/settings-ui";

type Theme = "light" | "dark" | "system";

const OPTIONS: { value: Theme; label: string; description: string; icon: typeof Sun }[] = [
	{ value: "light", label: "Light", description: "Dark text on a pale background.", icon: Sun },
	{ value: "dark", label: "Dark", description: "Easier on the eyes in a dim room.", icon: Moon },
	{ value: "system", label: "Match system", description: "Follows your device's setting.", icon: Monitor },
];

export function ThemePicker({ saved }: { saved: Theme }) {
	const { setTheme } = useTheme();
	const [value, setValue] = useState<Theme>(saved);
	const [savedValue, setSavedValue] = useState<Theme>(saved);
	const applied = useRef(false);

	// The account preference is the source of truth: apply it once in case this browser was set differently.
	useEffect(() => {
		if (applied.current) return;
		applied.current = true;
		setTheme(saved);
	}, [saved, setTheme]);

	async function choose(next: Theme) {
		const previous = savedValue;
		setValue(next);
		setTheme(next);
		try {
			await api("/me/preferences", { method: "PATCH", json: { theme: next } });
			setSavedValue(next);
			toast.success("Theme saved");
		} catch (caught) {
			setValue(previous);
			setTheme(previous);
			toast.error(`Your theme could not be saved. ${errorMessage(caught)}`);
		}
	}

	return (
		<Panel title="Theme">
			<RadioGroup
				value={value}
				onValueChange={(next) => void choose(next as Theme)}
				aria-label="Theme"
				className="grid gap-3 sm:grid-cols-3"
			>
				{OPTIONS.map((option) => {
					const Icon = option.icon;
					const selected = value === option.value;
					return (
						// biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control
						<label
							key={option.value}
							className={cn(
								"has-[:focus-visible]:ring-ring flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors has-[:focus-visible]:ring-2",
								selected ? "border-primary bg-primary-soft" : "border-border-strong hover:bg-muted/60",
							)}
						>
							<RadioGroupItem value={option.value} className="mt-0.5" />
							<span className="min-w-0">
								<span className="flex items-center gap-1.5 text-sm font-medium">
									<Icon className="text-muted-foreground size-4" aria-hidden />
									{option.label}
								</span>
								<span className="text-muted-foreground block text-xs">{option.description}</span>
							</span>
						</label>
					);
				})}
			</RadioGroup>
		</Panel>
	);
}
