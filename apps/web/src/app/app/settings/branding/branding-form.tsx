"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { ImageUp, Keyboard, ScanFace, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/form-bits";
import { BrandMark } from "@/components/brand";
import { ApiError, api, errorMessage } from "@/lib/api";

import { Panel } from "../_components/settings-ui";

type Branding = {
	brandColour: string | null;
	logoDataUrl: string | null;
	kioskWelcome: string | null;
	kioskCss: string | null;
};

const DEFAULT_COLOUR = "#1f6f5c";
const LOGO_MAX_SIDE = 512;
const LOGO_MAX_BYTES = 200 * 1024;

function contrastWithWhite(hex: string): number {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0;
	const channel = (i: number) => {
		const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	return 1.05 / (0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5) + 0.05);
}

/** Scales the image down to at most 512px on its longest side and re-encodes it as WebP. */
async function prepareLogo(file: File): Promise<string> {
	if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
		throw new Error("Upload a PNG, JPEG or WebP image.");
	}
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, LOGO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	const dataUrl = canvas.toDataURL("image/webp", 0.9);
	const bytes = Math.ceil(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);
	if (bytes > LOGO_MAX_BYTES)
		throw new Error("That image is still over 200 KB after resizing. Try a simpler one.");
	return dataUrl;
}

export function BrandingForm({
	initial,
	organisationName,
	canEdit,
	allowedProperties,
}: {
	initial: Branding;
	organisationName: string;
	canEdit: boolean;
	allowedProperties: string[];
}) {
	const router = useRouter();
	const fileRef = useRef<HTMLInputElement>(null);
	const ids = { colour: useId(), welcome: useId(), css: useId() };
	const [logo, setLogo] = useState(initial.logoDataUrl);
	const [colour, setColour] = useState(initial.brandColour ?? "");
	const [welcome, setWelcome] = useState(initial.kioskWelcome ?? "");
	const [css, setCss] = useState(initial.kioskCss ?? "");
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [pending, setPending] = useState(false);

	const effectiveColour = colour || DEFAULT_COLOUR;
	const contrast = contrastWithWhite(effectiveColour);
	const colourValid = !colour || /^#[0-9a-f]{6}$/i.test(colour);

	async function save(event: React.FormEvent) {
		event.preventDefault();
		setPending(true);
		setErrors({});
		try {
			const saved = await api<Branding>("/organisation/branding", {
				method: "PATCH",
				json: {
					brandColour: colour || null,
					logoDataUrl: logo,
					kioskWelcome: welcome.trim() || null,
					kioskCss: css.trim() || null,
				},
			});
			setCss(saved.kioskCss ?? "");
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

			<Panel title="Preview" description="Roughly how the kiosk header and main button will look.">
				<div className="overflow-hidden rounded-lg border">
					<div className="bg-surface flex items-center gap-3 border-b px-4 py-3">
						{logo ? (
							// biome-ignore lint/performance/noImgElement: data URL preview
							<img src={logo} alt="" className="h-8 w-auto max-w-32 object-contain" />
						) : (
							<BrandMark className="size-7" />
						)}
						<span className="font-semibold">{organisationName}</span>
					</div>
					<div className="bg-background flex flex-col items-center gap-3 px-4 py-6 text-center">
						{welcome.trim() ? <p className="text-muted-foreground text-sm">{welcome.trim()}</p> : null}
						<div className="flex flex-wrap justify-center gap-2">
							<span
								className="inline-flex h-12 items-center gap-2 rounded-lg px-4 font-semibold text-white"
								style={{ background: effectiveColour }}
							>
								<ScanFace className="size-5" />
								Check in with my face
							</span>
							<span className="border-border-strong bg-surface inline-flex h-12 items-center gap-2 rounded-lg border-2 px-4 font-semibold">
								<Keyboard className="size-5" />
								Check in with my PIN
							</span>
						</div>
					</div>
				</div>
			</Panel>

			<Panel
				title="Logo"
				description="PNG, JPEG or WebP. We scale it down to 512 pixels and keep it under 200 KB."
			>
				<div className="flex flex-wrap items-center gap-3">
					{logo ? (
						// biome-ignore lint/performance/noImgElement: data URL preview
						<img
							src={logo}
							alt="Current logo"
							className="bg-surface h-14 w-auto max-w-40 rounded border object-contain p-1"
						/>
					) : (
						<span className="text-muted-foreground text-sm">
							No logo yet. The AttendAI mark is shown instead.
						</span>
					)}
					<input
						ref={fileRef}
						type="file"
						accept="image/png,image/jpeg,image/webp"
						className="sr-only"
						aria-label="Upload logo"
						onChange={async (e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (!file) return;
							try {
								setLogo(await prepareLogo(file));
								setErrors((prev) => ({ ...prev, logoDataUrl: "" }));
							} catch (caught) {
								setErrors((prev) => ({
									...prev,
									logoDataUrl: caught instanceof Error ? caught.message : "Couldn't read that image.",
								}));
							}
						}}
					/>
					{canEdit ? (
						<>
							<Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
								<ImageUp />
								{logo ? "Replace logo" : "Upload logo"}
							</Button>
							{logo ? (
								<Button type="button" variant="ghost" onClick={() => setLogo(null)}>
									<Trash2 />
									Remove
								</Button>
							) : null}
						</>
					) : null}
				</div>
				{errors.logoDataUrl ? <p className="text-destructive mt-2 text-sm">{errors.logoDataUrl}</p> : null}
			</Panel>

			<Panel
				title="Brand colour"
				description="Used for the main kiosk buttons. It has to be dark enough for white text to be readable."
			>
				<div className="flex flex-wrap items-end gap-3">
					<div className="space-y-1.5">
						<Label htmlFor={ids.colour}>Colour</Label>
						<div className="flex items-center gap-2">
							<input
								type="color"
								aria-label="Pick a colour"
								value={effectiveColour}
								disabled={!canEdit}
								onChange={(e) => setColour(e.target.value)}
								className="h-10 w-12 cursor-pointer rounded border bg-transparent p-1"
							/>
							<Input
								id={ids.colour}
								value={colour}
								placeholder={DEFAULT_COLOUR}
								disabled={!canEdit}
								onChange={(e) => setColour(e.target.value.trim())}
								className="h-10 w-32 font-mono"
								aria-invalid={errors.brandColour ? true : undefined}
							/>
						</div>
					</div>
					{colour ? (
						<Button type="button" variant="ghost" disabled={!canEdit} onClick={() => setColour("")}>
							Use the default
						</Button>
					) : null}
				</div>
				<p
					className={
						!colourValid || contrast < 4.5
							? "text-destructive mt-2 text-sm"
							: "text-muted-foreground mt-2 text-sm"
					}
				>
					{!colourValid
						? "Use a colour like #1f6f5c."
						: contrast < 4.5
							? `Contrast with white text is ${contrast.toFixed(1)}:1. It needs to be at least 4.5:1, so choose a darker shade.`
							: `Contrast with white text is ${contrast.toFixed(1)}:1, which is readable.`}
				</p>
				{errors.brandColour ? <p className="text-destructive mt-1 text-sm">{errors.brandColour}</p> : null}
			</Panel>

			<Panel
				title="Kiosk welcome"
				description="A short line above the check-in buttons. Leave it blank for none."
			>
				<div className="max-w-xl space-y-1.5">
					<Label htmlFor={ids.welcome}>Welcome line</Label>
					<Input
						id={ids.welcome}
						value={welcome}
						maxLength={120}
						disabled={!canEdit}
						placeholder="Welcome to Northfield. Please check in as you arrive."
						onChange={(e) => setWelcome(e.target.value)}
					/>
				</div>
			</Panel>

			<Panel
				title="Kiosk CSS"
				description="Optional styling for the kiosk only. It can change colours, fonts, borders and spacing. It can't load files from other sites, run scripts, or move, hide or restyle the check-in buttons, keypads, status icons and staff tools."
			>
				<div className="space-y-1.5">
					<Label htmlFor={ids.css}>CSS</Label>
					<Textarea
						id={ids.css}
						rows={8}
						value={css}
						disabled={!canEdit}
						spellCheck={false}
						placeholder={".kiosk-header {\n  background: #0f2a24;\n  color: white;\n}"}
						className="font-mono text-sm"
						aria-invalid={errors.kioskCss ? true : undefined}
						onChange={(e) => setCss(e.target.value)}
					/>
				</div>
				{errors.kioskCss ? (
					<ul className="text-destructive mt-2 list-disc space-y-0.5 pl-5 text-sm">
						{errors.kioskCss.split("\n").map((line) => (
							<li key={line}>{line}</li>
						))}
					</ul>
				) : null}
				<details className="text-muted-foreground mt-3 text-sm">
					<summary className="cursor-pointer">What you can use</summary>
					<p className="mt-2">
						Useful classes: <code>.kiosk-header</code>, <code>.kiosk-main</code>, <code>.kiosk-welcome</code>,{" "}
						<code>.kiosk-title</code>, <code>.kiosk-logo</code>. Allowed properties:
					</p>
					<p className="mt-1 font-mono text-xs leading-relaxed">{allowedProperties.join(", ")}</p>
				</details>
			</Panel>

			{canEdit ? (
				<div className="flex gap-2">
					<Button type="submit" disabled={pending || !colourValid || (Boolean(colour) && contrast < 4.5)}>
						{pending ? <Spinner /> : null}
						Save branding
					</Button>
				</div>
			) : null}
		</form>
	);
}
