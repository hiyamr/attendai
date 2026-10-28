"use client";

import {
	BRAND_FONTS,
	BRAND_RADII,
	type BrandFontId,
	type BrandRadius,
	contrast,
	isHex,
	readableOn,
	type Theme,
	themeCss,
	themeProblems,
} from "@attendai/shared/branding";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import {
	CalendarDays,
	ImageUp,
	Keyboard,
	LayoutDashboard,
	ScanFace,
	Trash2,
	Users,
	Wifi,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { FormAlert } from "@/components/auth/form-bits";
import { BrandMark } from "@/components/brand";
import { ApiError, api, errorMessage } from "@/lib/api";

import { Panel } from "../_components/settings-ui";

const IMAGE_MAX_BYTES = 200 * 1024;

/** Scales an image down (512px for logos, 256px square for the icon) and re-encodes it as WebP. */
async function prepareImage(file: File, maxSide: number): Promise<string> {
	if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
		throw new Error("Upload a PNG, JPEG or WebP image.");
	}
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	const dataUrl = canvas.toDataURL("image/webp", 0.92);
	const bytes = Math.ceil(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);
	if (bytes > IMAGE_MAX_BYTES)
		throw new Error("That image is still over 200 KB after resizing. Try a simpler one.");
	return dataUrl;
}

export function BrandingForm({
	initial,
	organisationName,
	canEdit,
	allowedProperties,
}: {
	initial: Theme;
	organisationName: string;
	canEdit: boolean;
	allowedProperties: string[];
}) {
	const router = useRouter();
	const [theme, setTheme] = useState<Theme>(initial);
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [pending, setPending] = useState(false);
	const set = <K extends keyof Theme>(key: K, value: Theme[K]) => {
		setTheme((prev) => ({ ...prev, [key]: value }));
		setErrors((prev) => ({ ...prev, [key]: "" }));
	};
	const live = Object.fromEntries(themeProblems(theme).map((p) => [p.path, p.message])) as Record<
		string,
		string
	>;
	const message = (key: keyof Theme) => errors[key] || live[key] || null;
	const dirty = JSON.stringify(theme) !== JSON.stringify(initial);

	async function save(event: React.FormEvent) {
		event.preventDefault();
		setPending(true);
		setErrors({});
		try {
			const saved = await api<Theme>("/organisation/branding", { method: "PATCH", json: theme });
			setTheme(saved);
			toast.success("Branding saved. Kiosks update at their next sync.");
			router.refresh();
		} catch (caught) {
			const fields = caught instanceof ApiError ? caught.fieldErrors() : {};
			setErrors(Object.keys(fields).length ? fields : { form: errorMessage(caught) });
		} finally {
			setPending(false);
		}
	}

	return (
		<form onSubmit={save} className="space-y-5" noValidate>
			{errors.form ? <FormAlert>{errors.form}</FormAlert> : null}

			<Preview theme={theme} organisationName={organisationName} />

			<Panel title="Identity" description="Shown instead of AttendAI wherever your organisation appears.">
				<div className="space-y-5">
					<TextRow
						label="App name"
						hint="Optional. For example, “Attendance”. Leave blank to show your logo, or your organisation name."
						value={theme.appName ?? ""}
						maxLength={40}
						disabled={!canEdit}
						onChange={(v) => set("appName", v || null)}
						error={message("appName")}
					/>
					<ImageRow
						label="Logo for light backgrounds"
						hint="Used on white pages, the consent page and light sidebars."
						value={theme.logo}
						maxSide={512}
						disabled={!canEdit}
						onChange={(v) => set("logo", v)}
						error={message("logo")}
						previewClass="bg-white"
					/>
					<ImageRow
						label="Logo for dark backgrounds"
						hint="A white or light version, used on a dark sidebar, the kiosk header and in dark mode."
						value={theme.logoDark}
						maxSide={512}
						disabled={!canEdit}
						onChange={(v) => set("logoDark", v)}
						error={message("logoDark")}
						previewClass="bg-[#1b1f2e]"
					/>
					<ImageRow
						label="App icon"
						hint="A square mark for the browser tab. 256 pixels works well."
						value={theme.icon}
						maxSide={256}
						disabled={!canEdit}
						onChange={(v) => set("icon", v)}
						error={message("icon")}
						previewClass="bg-white"
					/>
				</div>
			</Panel>

			<Panel
				title="Colours"
				description="We check every colour so text stays readable. Dark mode uses lighter versions automatically."
			>
				<div className="grid gap-5 sm:grid-cols-2">
					<ColourRow
						label="Primary"
						hint="Buttons, links and focus outlines."
						value={theme.primary}
						disabled={!canEdit}
						onChange={(v) => set("primary", v)}
						error={message("primary")}
						note={
							isHex(theme.primary) ? `White text: ${contrast(theme.primary, "#ffffff").toFixed(1)}:1` : null
						}
					/>
					<ColourRow
						label="Accent"
						hint="Small highlights, like the marker on the current page."
						value={theme.accent}
						disabled={!canEdit}
						onChange={(v) => set("accent", v)}
						error={message("accent")}
					/>
					<ColourRow
						label="Sidebar and kiosk header"
						hint="Text colour is picked for you."
						value={theme.sidebar}
						disabled={!canEdit}
						onChange={(v) => set("sidebar", v)}
						error={message("sidebar")}
						note={
							isHex(theme.sidebar)
								? `Text: ${readableOn(theme.sidebar) === "#ffffff" ? "white" : "dark"}`
								: null
						}
					/>
					<ColourRow
						label="Page background"
						hint="Keep it very light. Light mode only."
						value={theme.background}
						disabled={!canEdit}
						onChange={(v) => set("background", v)}
						error={message("background")}
					/>
				</div>
			</Panel>

			<Panel title="Typography and shape">
				<div className="grid gap-5 sm:grid-cols-3">
					<SelectRow
						label="Heading font"
						value={theme.headingFont ?? ""}
						disabled={!canEdit}
						onChange={(v) => set("headingFont", (v || null) as BrandFontId | null)}
						options={BRAND_FONTS.map((f) => ({ value: f.id, label: f.label }))}
						placeholder="Same as body"
					/>
					<SelectRow
						label="Body font"
						value={theme.bodyFont ?? ""}
						disabled={!canEdit}
						onChange={(v) => set("bodyFont", (v || null) as BrandFontId | null)}
						options={BRAND_FONTS.map((f) => ({ value: f.id, label: f.label }))}
						placeholder="AttendAI default"
					/>
					<SelectRow
						label="Corners"
						value={theme.radius ?? ""}
						disabled={!canEdit}
						onChange={(v) => set("radius", (v || null) as BrandRadius | null)}
						options={(Object.keys(BRAND_RADII) as BrandRadius[]).map((r) => ({
							value: r,
							label: r === "sharp" ? "Sharp" : r === "standard" ? "Standard" : "Rounded",
						}))}
						placeholder="AttendAI default"
					/>
				</div>
				<p className="text-muted-foreground mt-3 text-sm">
					Fonts are hosted by AttendAI, so kiosks can use them offline once they&apos;ve loaded them online.
				</p>
			</Panel>

			<Panel title="Kiosk" description="Extra touches for the check-in screen.">
				<div className="space-y-5">
					<TextRow
						label="Welcome line"
						hint="Shown above the check-in buttons."
						value={theme.kioskWelcome ?? ""}
						maxLength={120}
						disabled={!canEdit}
						onChange={(v) => set("kioskWelcome", v || null)}
						error={message("kioskWelcome")}
					/>
					<CssRow
						value={theme.kioskCss ?? ""}
						disabled={!canEdit}
						onChange={(v) => set("kioskCss", v || null)}
						error={message("kioskCss")}
						allowedProperties={allowedProperties}
					/>
				</div>
			</Panel>

			{canEdit ? (
				<div className="bg-background/95 sticky bottom-0 flex flex-wrap items-center gap-2 border-t py-3">
					<Button type="submit" disabled={pending || !dirty || Object.keys(live).length > 0}>
						{pending ? <Spinner /> : null}
						Save branding
					</Button>
					{dirty ? (
						<Button type="button" variant="ghost" onClick={() => setTheme(initial)}>
							Undo changes
						</Button>
					) : null}
					{Object.keys(live).length > 0 ? (
						<span className="text-destructive text-sm">Fix the highlighted fields to save.</span>
					) : null}
				</div>
			) : null}
		</form>
	);
}

/** A small dashboard and kiosk drawn with the theme, scoped so the rest of the page keeps its look. */
function Preview({ theme, organisationName }: { theme: Theme; organisationName: string }) {
	const css = themeCss(theme, ".brand-preview");
	const sidebarDark = isHex(theme.sidebar) && readableOn(theme.sidebar) === "#ffffff";
	const name = theme.appName ?? null;
	const logo = (onDark: boolean) => {
		const src = onDark ? (theme.logoDark ?? theme.logo) : (theme.logo ?? theme.logoDark);
		if (!src && !name) {
			return (
				<>
					<BrandMark className="size-5" />
					<span>AttendAI</span>
				</>
			);
		}
		return (
			<>
				{/* biome-ignore lint/performance/noImgElement: data URL preview */}
				{src ? <img src={src} alt="" className="h-7 w-auto max-w-32 object-contain" /> : null}
				{name ? <span className="truncate">{name}</span> : null}
			</>
		);
	};
	return (
		<Panel title="Preview">
			{css ? <style>{css}</style> : null}
			<div className="brand-preview grid gap-4 lg:grid-cols-[3fr_2fr]">
				<div className="bg-background overflow-hidden rounded-[var(--radius)] border">
					<div className="grid grid-cols-[9.5rem_1fr]">
						<div data-brand-sidebar className="bg-sidebar text-sidebar-foreground border-r p-3 text-sm">
							<div className="mb-3 flex min-w-0 items-center gap-2 font-semibold">{logo(sidebarDark)}</div>
							{[
								{ icon: LayoutDashboard, label: "Dashboard", active: true },
								{ icon: CalendarDays, label: "Sessions" },
								{ icon: Users, label: "Students" },
							].map(({ icon: Icon, label, active }) => (
								<div
									key={label}
									className={cn(
										"relative flex h-8 items-center gap-2 rounded-[calc(var(--radius)*0.75)] px-2",
										active && "bg-sidebar-accent font-medium",
									)}
								>
									{active ? (
										<span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-[var(--brand-accent,var(--primary))]" />
									) : null}
									<Icon className={cn("size-4", active ? "text-primary" : "text-muted-foreground")} />
									{label}
								</div>
							))}
							<p className="text-muted-foreground mt-6 text-[0.65rem]">Powered by AttendAI</p>
						</div>
						<div className="space-y-3 p-4">
							<h3 className="text-lg font-semibold tracking-[-0.02em]">Good morning</h3>
							<div className="bg-surface rounded-[var(--radius)] border p-3 text-sm">
								<p className="font-medium">Year 9 Science</p>
								<p className="text-muted-foreground text-xs">Starts at 15:45 · 18 expected</p>
							</div>
							<div className="flex flex-wrap gap-2">
								<span className="bg-primary text-primary-foreground inline-flex h-8 items-center rounded-[calc(var(--radius)*0.75)] px-3 text-sm font-medium">
									Start session
								</span>
								<span className="text-primary inline-flex h-8 items-center px-1 text-sm font-medium underline underline-offset-4">
									View register
								</span>
							</div>
						</div>
					</div>
				</div>
				<div className="bg-background flex flex-col overflow-hidden rounded-[var(--radius)] border">
					<div
						data-brand-sidebar
						className="bg-surface flex items-center gap-2 border-b px-3 py-2 text-sm font-semibold"
					>
						{logo(sidebarDark)}
						{!name ? <span className="truncate">{organisationName}</span> : null}
						<Wifi className="text-muted-foreground ml-auto size-4" />
					</div>
					<div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
						{theme.kioskWelcome ? (
							<p className="text-muted-foreground text-xs">{theme.kioskWelcome}</p>
						) : null}
						<h3 className="font-semibold">Check in for Year 9 Science</h3>
						<span className="bg-primary text-primary-foreground inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius)] text-sm font-semibold">
							<ScanFace className="size-4" />
							Check in with my face
						</span>
						<span className="border-border-strong bg-surface inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius)] border-2 text-sm font-semibold">
							<Keyboard className="size-4" />
							Check in with my PIN
						</span>
					</div>
				</div>
			</div>
		</Panel>
	);
}

function Field({
	label,
	hint,
	error,
	htmlFor,
	children,
}: {
	label: string;
	hint?: string;
	error?: string | null;
	htmlFor?: string;
	children: React.ReactNode;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{error ? (
				<p className="text-destructive text-sm whitespace-pre-line">{error}</p>
			) : hint ? (
				<p className="text-muted-foreground text-sm">{hint}</p>
			) : null}
		</div>
	);
}

function TextRow(props: {
	label: string;
	hint?: string;
	value: string;
	maxLength: number;
	disabled: boolean;
	onChange: (value: string) => void;
	error?: string | null;
}) {
	const id = useId();
	return (
		<Field label={props.label} hint={props.hint} error={props.error} htmlFor={id}>
			<Input
				id={id}
				value={props.value}
				maxLength={props.maxLength}
				disabled={props.disabled}
				onChange={(e) => props.onChange(e.target.value)}
				className="max-w-xl"
			/>
		</Field>
	);
}

function ColourRow(props: {
	label: string;
	hint: string;
	value: string | null;
	disabled: boolean;
	onChange: (value: string | null) => void;
	error?: string | null;
	note?: string | null;
}) {
	const id = useId();
	return (
		<Field
			label={props.label}
			hint={props.note ? `${props.hint} ${props.note}.` : props.hint}
			error={props.error}
			htmlFor={id}
		>
			<div className="flex items-center gap-2">
				<input
					type="color"
					aria-label={`Pick ${props.label.toLowerCase()} colour`}
					value={isHex(props.value) ? props.value : "#ffffff"}
					disabled={props.disabled}
					onChange={(e) => props.onChange(e.target.value)}
					className="h-10 w-12 cursor-pointer rounded border bg-transparent p-1"
				/>
				<Input
					id={id}
					value={props.value ?? ""}
					placeholder="Default"
					disabled={props.disabled}
					onChange={(e) => props.onChange(e.target.value.trim() || null)}
					className="h-10 w-32 font-mono"
					aria-invalid={props.error ? true : undefined}
				/>
				{props.value ? (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={props.disabled}
						onClick={() => props.onChange(null)}
					>
						Reset
					</Button>
				) : null}
			</div>
		</Field>
	);
}

function SelectRow(props: {
	label: string;
	value: string;
	disabled: boolean;
	onChange: (value: string) => void;
	options: { value: string; label: string }[];
	placeholder: string;
}) {
	const id = useId();
	return (
		<Field label={props.label} htmlFor={id}>
			<NativeSelect
				id={id}
				value={props.value}
				disabled={props.disabled}
				onChange={(e) => props.onChange(e.target.value)}
				className="h-10 w-full"
			>
				<NativeSelectOption value="">{props.placeholder}</NativeSelectOption>
				{props.options.map((o) => (
					<NativeSelectOption key={o.value} value={o.value}>
						{o.label}
					</NativeSelectOption>
				))}
			</NativeSelect>
		</Field>
	);
}

function ImageRow(props: {
	label: string;
	hint: string;
	value: string | null;
	maxSide: number;
	disabled: boolean;
	onChange: (value: string | null) => void;
	error?: string | null;
	previewClass: string;
}) {
	const fileRef = useRef<HTMLInputElement>(null);
	const [problem, setProblem] = useState<string | null>(null);
	return (
		<Field label={props.label} hint={props.hint} error={problem || props.error}>
			<div className="flex flex-wrap items-center gap-3">
				{props.value ? (
					// biome-ignore lint/performance/noImgElement: data URL preview
					<img
						src={props.value}
						alt=""
						className={cn("h-14 w-auto max-w-44 rounded border object-contain p-1.5", props.previewClass)}
					/>
				) : (
					<span className="text-muted-foreground text-sm">None</span>
				)}
				<input
					ref={fileRef}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					className="sr-only"
					aria-label={`Upload ${props.label.toLowerCase()}`}
					onChange={async (e) => {
						const file = e.target.files?.[0];
						e.target.value = "";
						if (!file) return;
						try {
							props.onChange(await prepareImage(file, props.maxSide));
							setProblem(null);
						} catch (caught) {
							setProblem(caught instanceof Error ? caught.message : "Couldn't read that image.");
						}
					}}
				/>
				{!props.disabled ? (
					<>
						<Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
							<ImageUp />
							{props.value ? "Replace" : "Upload"}
						</Button>
						{props.value ? (
							<Button type="button" variant="ghost" size="sm" onClick={() => props.onChange(null)}>
								<Trash2 />
								Remove
							</Button>
						) : null}
					</>
				) : null}
			</div>
		</Field>
	);
}

function CssRow(props: {
	value: string;
	disabled: boolean;
	onChange: (value: string) => void;
	error?: string | null;
	allowedProperties: string[];
}) {
	const id = useId();
	return (
		<Field
			label="Kiosk CSS"
			htmlFor={id}
			error={props.error}
			hint="Optional. Colours, fonts, borders and spacing only. It can't load files, run scripts, or change the check-in buttons, keypads, status icons or staff tools."
		>
			<Textarea
				id={id}
				rows={6}
				value={props.value}
				disabled={props.disabled}
				spellCheck={false}
				placeholder={".kiosk-title {\n  letter-spacing: -0.02em;\n}"}
				className="font-mono text-sm"
				onChange={(e) => props.onChange(e.target.value)}
			/>
			<details className="text-muted-foreground text-sm">
				<summary className="cursor-pointer">What you can use</summary>
				<p className="mt-2">
					Classes: <code>.kiosk-header</code>, <code>.kiosk-main</code>, <code>.kiosk-welcome</code>,{" "}
					<code>.kiosk-title</code>, <code>.kiosk-logo</code>. Properties:
				</p>
				<p className="mt-1 font-mono text-xs leading-relaxed">{props.allowedProperties.join(", ")}</p>
			</details>
		</Field>
	);
}
