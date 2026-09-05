"use client";

import { cn } from "@attendai/ui/lib/utils";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const OPTIONS = [
	{ value: "system", label: "Match system", icon: Monitor },
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
] as const;

const subscribe = () => () => {};

/** Three-way theme choice. Renders neutral until mounted so the server and client markup agree. */
export function ThemeSwitch() {
	const { theme, setTheme } = useTheme();
	const mounted = useSyncExternalStore(
		subscribe,
		() => true,
		() => false,
	);
	const active = mounted ? (theme ?? "system") : null;

	return (
		<fieldset className="bg-surface inline-flex items-center gap-0.5 rounded-md border p-0.5">
			<legend className="sr-only">Colour theme</legend>
			{OPTIONS.map((option) => {
				const Icon = option.icon;
				const pressed = active === option.value;
				return (
					<button
						key={option.value}
						type="button"
						aria-pressed={pressed}
						aria-label={option.label}
						title={option.label}
						onClick={() => setTheme(option.value)}
						className={cn(
							"text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-9 items-center justify-center rounded-[5px] transition-colors outline-none focus-visible:ring-2",
							pressed && "bg-muted text-foreground",
						)}
					>
						<Icon className="size-4" aria-hidden />
					</button>
				);
			})}
		</fieldset>
	);
}
