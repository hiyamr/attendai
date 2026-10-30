"use client";

import { isHex, readableOn, type Theme, themeCss } from "@attendai/shared/branding";
import { Button } from "@attendai/ui/components/button";
import { Dialog, DialogContent, DialogTitle } from "@attendai/ui/components/dialog";
import { cn } from "@attendai/ui/lib/utils";
import {
	BarChart3,
	CalendarDays,
	Camera,
	ClipboardList,
	Keyboard,
	LayoutDashboard,
	Maximize2,
	Monitor,
	Moon,
	ScanFace,
	Sun,
	UserRoundCog,
	Users,
	UsersRound,
	Wifi,
} from "lucide-react";
import { useState } from "react";

import { BrandMark } from "@/components/brand";

type Screen = "dashboard" | "kiosk" | "consent" | "email";

const SCREENS: { id: Screen; label: string }[] = [
	{ id: "dashboard", label: "Dashboard" },
	{ id: "kiosk", label: "Kiosk" },
	{ id: "consent", label: "Consent page" },
	{ id: "email", label: "Email" },
];

/**
 * A live preview of the theme on the main screens, drawn with the app's own components and
 * scoped to the preview box. It has its own light and dark switch so both can be checked.
 */
export function BrandPreview({
	theme,
	organisationName,
	large = false,
}: {
	theme: Theme;
	organisationName: string;
	large?: boolean;
}) {
	const [screen, setScreen] = useState<Screen>("dashboard");
	const [mode, setMode] = useState<"light" | "dark">("light");
	const [expanded, setExpanded] = useState(false);
	const css = themeCss(theme, ".brand-preview");
	const name = theme.appName ?? organisationName;
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div role="tablist" aria-label="Preview screen" className="bg-muted flex rounded-lg p-0.5">
					{SCREENS.map((s) => (
						<button
							key={s.id}
							type="button"
							role="tab"
							aria-selected={screen === s.id}
							onClick={() => setScreen(s.id)}
							className={cn(
								"focus-visible:ring-ring rounded-md px-2.5 py-1 text-sm transition-colors outline-none focus-visible:ring-2",
								screen === s.id
									? "bg-surface text-foreground font-medium shadow-sm"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{s.label}
						</button>
					))}
				</div>
				<fieldset className="bg-muted m-0 flex min-w-0 rounded-lg border-0 p-0.5">
					<legend className="sr-only">Preview mode</legend>
					{(["light", "dark"] as const).map((m) => (
						<button
							key={m}
							type="button"
							aria-pressed={mode === m}
							aria-label={m === "light" ? "Light mode" : "Dark mode"}
							onClick={() => setMode(m)}
							className={cn(
								"focus-visible:ring-ring grid size-7 place-items-center rounded-md outline-none focus-visible:ring-2",
								mode === m ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground",
							)}
						>
							{m === "light" ? <Sun className="size-4" /> : <Moon className="size-4" />}
						</button>
					))}
				</fieldset>
			</div>
			{css ? <style>{css}</style> : null}
			<div
				className={cn(
					"brand-preview bg-background overflow-hidden rounded-xl border shadow-[var(--shadow-pop)]",
					mode === "dark" ? "dark" : "light",
				)}
				// Full screen shows the same layout enlarged, like zooming in, rather than stretched.
				style={large ? { zoom: 1.45 } : undefined}
			>
				{screen === "dashboard" ? <DashboardScreen theme={theme} name={name} /> : null}
				{screen === "kiosk" ? <KioskScreen theme={theme} name={name} /> : null}
				{screen === "consent" ? <ConsentScreen theme={theme} name={name} /> : null}
				{screen === "email" ? <EmailScreen theme={theme} name={name} /> : null}
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-muted-foreground text-xs">
					A preview with sample data. Your real pages use the theme once you save.
				</p>
				{large ? null : (
					<Button type="button" variant="outline" size="xs" onClick={() => setExpanded(true)}>
						<Maximize2 />
						Full screen
					</Button>
				)}
			</div>
			{large ? null : (
				<Dialog open={expanded} onOpenChange={setExpanded}>
					<DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-[min(64rem,94vw)]">
						<DialogTitle>Theme preview</DialogTitle>
						<BrandPreview theme={theme} organisationName={organisationName} large />
					</DialogContent>
				</Dialog>
			)}
		</div>
	);
}

function BrowserBar({ url }: { url: string }) {
	return (
		<div className="bg-muted flex items-center gap-3 border-b px-3 py-2">
			<span className="flex gap-1.5" aria-hidden>
				<span className="bg-border-strong size-2.5 rounded-full" />
				<span className="bg-border-strong size-2.5 rounded-full" />
				<span className="bg-border-strong size-2.5 rounded-full" />
			</span>
			<span className="bg-surface text-muted-foreground flex-1 truncate rounded-md border px-2.5 py-0.5 text-[0.7rem]">
				{url}
			</span>
		</div>
	);
}

/** The organisation's mark: its logo for the background, its name, or AttendAI's mark as a last resort. */
function Mark({
	theme,
	name,
	onDark,
	size = "md",
}: {
	theme: Theme;
	name: string;
	onDark: boolean;
	size?: "sm" | "md";
}) {
	const src = onDark ? (theme.logoDark ?? theme.logo) : (theme.logo ?? theme.logoDark);
	const height = size === "sm" ? "h-6" : "h-8";
	return (
		<span className="flex min-w-0 items-center gap-2 font-semibold tracking-[-0.01em]">
			{src ? (
				// biome-ignore lint/performance/noImgElement: data URL preview
				<img src={src} alt="" className={cn(height, "w-auto max-w-28 shrink-0 object-contain")} />
			) : !theme.appName ? (
				<BrandMark className="size-5 shrink-0" />
			) : null}
			{!src || theme.appName ? <span className="truncate text-sm">{name}</span> : null}
		</span>
	);
}

/** The kiosk header always shows the name, as the real kiosk does, with the device underneath. */
function KioskMark({ theme, name }: { theme: Theme; name: string }) {
	const onDark = sidebarIsDark(theme);
	const src = onDark ? (theme.logoDark ?? theme.logo) : (theme.logo ?? theme.logoDark);
	return (
		<span className="flex min-w-0 items-center gap-2">
			{src ? (
				// biome-ignore lint/performance/noImgElement: data URL preview
				<img src={src} alt="" className="h-8 w-auto max-w-28 shrink-0 object-contain" />
			) : (
				<BrandMark className="size-6 shrink-0" />
			)}
			<span className="min-w-0 leading-tight">
				<span className="block truncate text-sm font-semibold">{name}</span>
				<span className="text-muted-foreground block text-[0.65rem]">Front desk</span>
			</span>
		</span>
	);
}

const sidebarIsDark = (theme: Theme) => isHex(theme.sidebar) && readableOn(theme.sidebar) === "#ffffff";

function DashboardScreen({ theme, name }: { theme: Theme; name: string }) {
	const nav = [
		{ icon: LayoutDashboard, label: "Dashboard", active: true },
		{ icon: CalendarDays, label: "Sessions" },
		{ icon: UsersRound, label: "Students" },
		{ icon: Users, label: "Groups" },
		{ icon: ClipboardList, label: "Attendance" },
		{ icon: BarChart3, label: "Reports" },
	];
	const weeks = [86, 91, 88, 93, 84, 89];
	return (
		<div>
			<BrowserBar url="app.attendai.co.uk/app" />
			<div className={cn("grid grid-cols-[10.5rem_minmax(0,1fr)]", "min-h-[22rem]")}>
				<div data-brand-sidebar className="bg-sidebar text-sidebar-foreground flex flex-col border-r p-3">
					<Mark theme={theme} name={name} onDark={sidebarIsDark(theme)} size="sm" />
					<nav className="mt-4 space-y-0.5 text-[0.8rem]">
						{nav.map(({ icon: Icon, label, active }) => (
							<div
								key={label}
								className={cn(
									"relative flex h-7 items-center gap-2 rounded-[calc(var(--radius)*0.8)] px-2",
									active ? "bg-sidebar-accent font-medium" : "opacity-85",
								)}
							>
								{active ? (
									<span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-[var(--brand-accent,var(--primary))]" />
								) : null}
								<Icon className={cn("size-3.5", active ? "text-primary" : "text-muted-foreground")} />
								{label}
							</div>
						))}
					</nav>
					<div className="mt-auto space-y-2 pt-4">
						<div className="flex items-center gap-2">
							<span className="bg-primary-soft text-primary grid size-6 place-items-center rounded-md text-[0.6rem] font-semibold">
								EH
							</span>
							<span className="min-w-0 text-[0.7rem] leading-tight">
								<span className="block truncate font-medium">Eleanor Hughes</span>
								<span className="text-muted-foreground block truncate">Owner</span>
							</span>
						</div>
						<p className="text-muted-foreground text-[0.6rem]">Powered by AttendAI</p>
					</div>
				</div>
				<div className="min-w-0 space-y-3 p-4">
					<div>
						<p className="text-muted-foreground text-[0.7rem]">Saturday 28 November</p>
						<h2 className="text-base font-semibold tracking-[-0.02em]">Good morning, Eleanor</h2>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button size="xs">New session</Button>
						<Button size="xs" variant="outline">
							Add student
						</Button>
					</div>
					<div className="grid grid-cols-3 gap-2">
						{[
							["Attendance", "89%"],
							["Present", "431"],
							["Late", "41"],
						].map(([label, value]) => (
							<div key={label} className="bg-surface rounded-[var(--radius)] border p-2.5">
								<p className="text-muted-foreground text-[0.65rem]">{label}</p>
								<p className="tabular text-lg font-semibold tracking-[-0.02em]">{value}</p>
							</div>
						))}
					</div>
					<div className="bg-surface rounded-[var(--radius)] border p-3">
						<div className="mb-2 flex items-center justify-between">
							<p className="text-xs font-medium">Attendance, last 6 weeks</p>
							<span className="text-primary text-[0.7rem] font-medium underline underline-offset-2">
								Reports
							</span>
						</div>
						<div className="flex h-16 items-end gap-2">
							{weeks.map((v, i) => (
								<span
									key={v + i * 100}
									className="flex-1 rounded-t-[calc(var(--radius)*0.5)]"
									style={{
										height: `${(v - 70) * 3}%`,
										background:
											i === weeks.length - 1
												? "var(--chart-2, var(--primary))"
												: "var(--chart-1, var(--primary))",
									}}
								/>
							))}
						</div>
					</div>
					<div className="bg-surface divide-y rounded-[var(--radius)] border text-xs">
						{[
							["Jack Thornton", "Absent last 3 sessions", "absent"],
							["Chloe Davies", "Late twice this week", "late"],
						].map(([who, why, tone]) => (
							<div key={who} className="flex items-center justify-between gap-2 px-3 py-2">
								<span className="min-w-0">
									<span className="block truncate font-medium">{who}</span>
									<span className="text-muted-foreground block truncate text-[0.65rem]">{why}</span>
								</span>
								<span
									className={cn(
										"rounded-[5px] border px-1.5 text-[0.65rem]",
										tone === "absent"
											? "border-absent/30 bg-absent-soft text-absent"
											: "border-late/30 bg-late-soft text-late",
									)}
								>
									{tone === "absent" ? "Absent" : "Late"}
								</span>
							</div>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}

function KioskScreen({ theme, name }: { theme: Theme; name: string }) {
	return (
		<div className={cn("flex flex-col", "min-h-[25rem]")}>
			<div data-brand-sidebar className="bg-surface flex items-center gap-3 border-b px-4 py-2.5">
				<KioskMark theme={theme} name={name} />
				<span className="tabular ml-auto text-sm font-semibold">09:41</span>
				<Wifi className="text-muted-foreground size-4" />
				<Camera className="text-muted-foreground size-4" />
			</div>
			<div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-6 text-center">
				{theme.kioskWelcome ? <p className="text-muted-foreground text-sm">{theme.kioskWelcome}</p> : null}
				<h2 className="text-2xl font-semibold tracking-[-0.03em]">Check in for Year 9 Science</h2>
				<div className="grid w-full max-w-md grid-cols-2 gap-3">
					<span className="bg-primary text-primary-foreground flex h-20 items-center justify-center gap-2 rounded-[calc(var(--radius)*1.4)] px-3 text-sm font-semibold">
						<ScanFace className="size-5" />
						Check in with my face
					</span>
					<span className="border-border-strong bg-surface flex h-20 items-center justify-center gap-2 rounded-[calc(var(--radius)*1.4)] border-2 px-3 text-sm font-semibold">
						<Keyboard className="size-5" />
						Check in with my PIN
					</span>
				</div>
				<p className="text-muted-foreground text-xs">No PIN with you? Ask your tutor to check you in.</p>
			</div>
			<div className="flex justify-end px-4 pb-3">
				<span className="bg-surface inline-flex h-7 items-center gap-1.5 rounded-[var(--radius)] border px-2.5 text-xs">
					<UserRoundCog className="size-3.5" />
					Staff
				</span>
			</div>
		</div>
	);
}

function ConsentScreen({ theme, name }: { theme: Theme; name: string }) {
	return (
		<div>
			<BrowserBar url="app.attendai.co.uk/consent/…" />
			<div className="mx-auto max-w-md space-y-4 px-5 py-6">
				<Mark theme={theme} name={name} onDark={false} />
				<div className="space-y-1">
					<h2 className="text-lg font-semibold tracking-[-0.02em]">
						Hi Sam, would you like to check in by face?
					</h2>
					<p className="text-muted-foreground text-xs">Please read this first. It takes about a minute.</p>
				</div>
				<div className="bg-surface divide-y rounded-[var(--radius)] border text-xs">
					<div className="space-y-0.5 px-3 py-2.5">
						<p className="font-semibold">It&apos;s your choice</p>
						<p className="text-muted-foreground">Checking in with your PIN counts exactly the same.</p>
					</div>
					<div className="space-y-0.5 px-3 py-2.5">
						<p className="font-semibold">Changing your mind</p>
						<p className="text-muted-foreground">You can withdraw at any time using this same link.</p>
					</div>
				</div>
				<div className="space-y-2 rounded-[var(--radius)] border p-3 text-xs">
					<p className="flex items-center gap-2">
						<span className="border-border-strong size-3.5 rounded-[4px] border" />I am 18 or over.
					</p>
					<p className="flex items-center gap-2">
						<span className="border-border-strong size-3.5 rounded-[4px] border" />I agree to face check-in.
					</p>
					<div className="flex gap-2 pt-1">
						<Button size="xs">I agree</Button>
						<Button size="xs" variant="ghost">
							No thanks
						</Button>
					</div>
				</div>
			</div>
		</div>
	);
}

function EmailScreen({ theme, name }: { theme: Theme; name: string }) {
	const band = theme.sidebar ?? theme.primary ?? "#1f6f5c";
	const bandText = isHex(band) ? readableOn(band) : "#ffffff";
	return (
		<div className="min-h-[22rem]">
			<div className="bg-muted space-y-0.5 border-b px-4 py-2.5 text-xs">
				<p>
					<span className="text-muted-foreground">From </span>
					{name}
				</p>
				<p className="font-medium">{name}: would you like to check in by face?</p>
			</div>
			<div className="bg-muted/50 p-5">
				<div className="mx-auto max-w-md overflow-hidden rounded-md border bg-white text-[#16201c] shadow-sm">
					<div className="px-4 py-3 text-sm font-bold" style={{ background: band, color: bandText }}>
						{name}
					</div>
					<div className="space-y-2 px-4 py-3 text-xs leading-relaxed">
						<p>
							{name} has asked whether you&apos;d like to use face check-in on their attendance kiosk.
							It&apos;s optional, and your PIN always works too.
						</p>
						<p>
							<span className="font-medium underline" style={{ color: theme.primary ?? "#1f6f5c" }}>
								Read what it involves and choose
							</span>
						</p>
						<p className="text-[#5b6660]">The link works for 14 days.</p>
					</div>
					<p className="px-4 pb-3 text-[0.65rem] text-[#5b6660]">Sent by {name} using AttendAI.</p>
				</div>
			</div>
			<p className="text-muted-foreground flex items-center gap-1.5 px-4 pb-3 text-[0.65rem]">
				<Monitor className="size-3" />
				Emails always use a light layout, because most email apps don&apos;t support dark styles reliably.
			</p>
		</div>
	);
}
