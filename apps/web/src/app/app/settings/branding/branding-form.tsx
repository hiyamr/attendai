"use client";

import {
	BRAND_FONTS,
	BRAND_RADII,
	type BrandFontId,
	type BrandRadius,
	contrast,
	EMPTY_THEME,
	isHex,
	readableOn,
	type Theme,
	themeProblems,
} from "@attendai/shared/branding";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { ImageUp, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { type Path, type PathValue, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormAlert } from "@/components/auth/form-bits";
import { ApiError, api, errorMessage } from "@/lib/api";

import { Panel } from "../_components/settings-ui";
import { BrandPreview } from "./brand-preview";

const IMAGE_MAX_BYTES = 200 * 1024;

const themeSchema = z.custom<Theme>().superRefine((theme, ctx) => {
	for (const p of themeProblems(theme)) ctx.addIssue({ code: "custom", path: [p.path], message: p.message });
});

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
	const [formError, setFormError] = useState<string | null>(null);
	const form = useForm<Theme>({ resolver: zodResolver(themeSchema), defaultValues: initial });
	const theme = useWatch({ control: form.control }) as Theme;
	const { errors, isDirty: dirty, isSubmitting: pending } = form.formState;
	// Validating on change also clears a server error for the field that was edited.
	const set = <K extends Path<Theme>>(key: K, value: PathValue<Theme, K>) =>
		form.setValue(key, value, { shouldDirty: true, shouldValidate: true });
	const live = Object.fromEntries(themeProblems(theme).map((p) => [p.path, p.message])) as Record<
		string,
		string
	>;
	const message = (key: keyof Theme) => errors[key]?.message || live[key] || null;
	const [resetOpen, setResetOpen] = useState(false);
	const hasBranding = Object.values(initial).some((value) => value !== null);

	const save = form.handleSubmit(async (values) => {
		setFormError(null);
		try {
			const saved = await api<Theme>("/organisation/branding", { method: "PATCH", json: values });
			form.reset(saved);
			toast.success("Branding saved. Kiosks update at their next sync.");
			router.refresh();
		} catch (caught) {
			const fields = caught instanceof ApiError ? caught.fieldErrors() : {};
			if (!Object.keys(fields).length) setFormError(errorMessage(caught));
			for (const [path, text] of Object.entries(fields))
				form.setError(path as keyof Theme, { message: text });
		}
	});

	return (
		<form onSubmit={save} noValidate className="grid gap-8">
			<div className="w-full">
				<BrandPreview theme={theme} organisationName={organisationName} />
			</div>
			<div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
				{formError ? (
					<div className="lg:col-span-full">
						<FormAlert>{formError}</FormAlert>
					</div>
				) : null}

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
					<div className="grid gap-6 @lg:grid-cols-2">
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
					<div className="grid gap-6 @lg:grid-cols-3">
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
					<div className="bg-background sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t px-1 py-3 shadow-[0_-12px_16px_-12px_rgb(0_0_0/0.25)] lg:col-span-full">
						<Button type="submit" disabled={pending || !dirty || Object.keys(live).length > 0}>
							{pending ? <Spinner /> : null}
							Save branding
						</Button>
						{dirty ? (
							<Button type="button" variant="ghost" onClick={() => form.reset()}>
								Undo changes
							</Button>
						) : null}
						{Object.keys(live).length > 0 ? (
							<span className="text-destructive text-sm">Fix the highlighted fields to save.</span>
						) : null}
						{hasBranding ? (
							<Button type="button" variant="ghost" className="ml-auto" onClick={() => setResetOpen(true)}>
								<RotateCcw />
								Reset to default
							</Button>
						) : null}
						<ConfirmDialog
							open={resetOpen}
							onOpenChange={setResetOpen}
							title="Reset branding to the default?"
							description="This removes your logos, colours, fonts, app name, kiosk welcome line and kiosk CSS. AttendAI's own look comes back on the dashboard, kiosks, consent pages and emails. Kiosks update at their next sync."
							confirmLabel="Reset branding"
							destructive
							onConfirm={async () => {
								const cleared = Object.fromEntries(Object.keys(EMPTY_THEME).map((key) => [key, null]));
								const saved = await api<Theme>("/organisation/branding", { method: "PATCH", json: cleared });
								form.reset(saved);
								setFormError(null);
								toast.success("Branding reset to the default.");
								router.refresh();
							}}
						/>
					</div>
				) : null}
			</div>
		</form>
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
