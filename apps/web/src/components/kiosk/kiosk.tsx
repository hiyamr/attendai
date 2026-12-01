"use client";

import { type BrandFontId, type BrandRadius, readableOn, themeCss } from "@attendai/shared/branding";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	AlertTriangle,
	Camera,
	CameraOff,
	Check,
	Clock3,
	Keyboard,
	RefreshCw,
	ScanFace,
	ShieldAlert,
	UserRoundCog,
	Wifi,
	WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useNow } from "@/components/app/use-now";
import { BrandMark } from "@/components/brand";
import { formatTime, formatTimeRange } from "@/lib/format";
import { getKioskSetting, setKioskSetting } from "@/lib/local-db";
import {
	type CheckinResult,
	type Health,
	type KioskBranding,
	type KioskSession,
	type KioskStatus,
	loadKioskToken,
	REJECTIONS,
	saveKioskToken,
	setElevatedToken,
	VISION_URL,
	VisionError,
	vision,
} from "@/lib/vision";

import { FaceCapture } from "./face-capture";
import { Keypad } from "./keypad";
import { StaffPanel } from "./staff-panel";

type Screen =
	| { kind: "ready" }
	| { kind: "code"; method: "face" | "pin" }
	| { kind: "pin" }
	// code is null when the student tapped face check-in without a code: the service picks them
	// out from this session's enrolled students, and asks for the code if it isn't sure.
	| { kind: "face"; code: string | null; interactionId: string; streamTicket: string }
	| { kind: "result"; result: CheckinResult; method: "face" | "pin" | "manual" }
	| { kind: "staff" };

const RESULT_MS = 4500;
const IDLE_MS = 45_000;
const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function Kiosk() {
	// null until the saved token has been read.
	const [hasToken, setHasToken] = useState<boolean | null>(null);
	const health = useQuery({
		queryKey: ["vision-health"],
		queryFn: () => vision<Health>("/health", { token: "none" }),
		refetchInterval: (query) => (query.state.status === "error" ? 4000 : 15_000),
		retry: false,
	});

	useEffect(() => {
		void loadKioskToken().then((token) => setHasToken(Boolean(token)));
	}, []);

	if (health.isPending || hasToken === null)
		return (
			<Shell>
				<Centered>
					<Spinner className="size-6" />
				</Centered>
			</Shell>
		);
	// A failed refetch keeps the last good data, and one blip should not tear down the screen in use.
	if (!health.data)
		return (
			<Shell>
				<ServiceUnavailable onRetry={() => health.refetch()} />
			</Shell>
		);
	const info = health.data;
	if (!info.paired)
		return (
			<Shell>
				<PairDevice onPaired={() => health.refetch()} />
			</Shell>
		);
	if (info.revoked) {
		return (
			<Shell>
				<Unlock revoked onUnlocked={() => undefined} />
			</Shell>
		);
	}
	if (!hasToken) {
		return (
			<Shell>
				<OpenKiosk onOpened={() => setHasToken(true)} />
			</Shell>
		);
	}
	return (
		<KioskReady
			onLocked={() => {
				setHasToken(false);
				void saveKioskToken(null);
			}}
		/>
	);
}

/** Branding saved from the last status, so the unlock and pairing screens show the organisation too. */
function useSavedBrand() {
	const [saved, setSaved] = useState<{ branding: KioskBranding; organizationName: string | null } | null>(
		null,
	);
	useEffect(() => {
		void getKioskSetting("brand")
			.then((raw) => setSaved(raw ? JSON.parse(raw) : null))
			.catch(() => setSaved(null));
	}, []);
	return saved;
}

function Shell({ children }: { children: React.ReactNode }) {
	const saved = useSavedBrand();
	const brand = saved?.branding ?? null;
	const name = brand?.appName ?? saved?.organizationName ?? null;
	return (
		<div className="kiosk-brand bg-background flex min-h-svh flex-col">
			<KioskTheme brand={brand} />
			<header className="flex items-center gap-2 px-5 py-4">
				<KioskLogo brand={brand} onDark={false} />
				<span className="font-semibold tracking-[-0.02em]">{name ?? "AttendAI"}</span>
			</header>
			<main className="flex flex-1 items-center justify-center px-5 pb-10">{children}</main>
		</div>
	);
}

/** A paired kiosk opens by itself: no passphrase, every morning or after a restart. */
function OpenKiosk({ onOpened }: { onOpened: () => void }) {
	const [error, setError] = useState<string | null>(null);
	const open = useCallback(async () => {
		setError(null);
		try {
			const token = await vision<{ token: string; scopes: string[]; expiresAt: string }>("/kiosk/unlock", {
				json: {},
				token: "none",
			});
			await saveKioskToken(token);
			onOpened();
		} catch (caught) {
			setError(caught instanceof VisionError ? caught.message : "The kiosk couldn't start.");
		}
	}, [onOpened]);
	useEffect(() => {
		void open();
	}, [open]);
	return (
		<Centered>
			{error ? (
				<>
					<p role="alert" className="text-destructive">
						{error}
					</p>
					<Button size="lg" variant="outline" onClick={() => void open()}>
						Try again
					</Button>
				</>
			) : (
				<Spinner className="size-6" />
			)}
		</Centered>
	);
}

function Centered({ children }: { children: React.ReactNode }) {
	return <div className="flex flex-col items-center gap-3 text-center">{children}</div>;
}

function ServiceUnavailable({ onRetry }: { onRetry: () => void }) {
	return (
		<div className="w-full max-w-xl space-y-5">
			<div className="flex items-center gap-3">
				<AlertTriangle className="text-late size-6" aria-hidden />
				<h1 className="text-2xl font-semibold tracking-[-0.02em]">The attendance service isn't running</h1>
			</div>
			<p className="text-muted-foreground">
				This page needs the AttendAI program on this computer. It handles the camera and keeps check-ins until
				they reach your workspace.
			</p>
			<ol className="list-decimal space-y-2 pl-5 text-sm">
				<li>
					Open a terminal in the AttendAI folder and run{" "}
					<code className="bg-muted rounded px-1.5 py-0.5">pnpm dev:vision</code>, or{" "}
					<code className="bg-muted rounded px-1.5 py-0.5">pnpm dev</code> to start everything.
				</li>
				<li>Wait until it says it's listening on {VISION_URL.replace("http://", "")}.</li>
				<li>This page checks again every few seconds.</li>
			</ol>
			<Button size="lg" variant="outline" onClick={onRetry}>
				<RefreshCw />
				Check again
			</Button>
		</div>
	);
}

// The kiosk forms use React Hook Form's own rules rather than zod, which keeps zod out of the kiosk bundle.
type PairValues = { code: string; name: string; passphrase: string; confirm: string };

function PairDevice({ onPaired }: { onPaired: () => void }) {
	const [error, setError] = useState<string | null>(null);
	const form = useForm<PairValues>({
		defaultValues: { code: "", name: "Front desk laptop", passphrase: "", confirm: "" },
	});
	const pending = form.formState.isSubmitting;
	return (
		<form
			className="w-full max-w-md space-y-5"
			onSubmit={form.handleSubmit(
				async (values) => {
					setError(null);
					try {
						await vision("/pair", {
							json: {
								code: values.code.trim(),
								deviceName: values.name.trim(),
								adminPassphrase: values.passphrase,
							},
							token: "none",
						});
						onPaired();
						window.location.reload();
					} catch (caught) {
						setError(
							caught instanceof VisionError && caught.code === "invalid_code"
								? "That pairing code isn't valid or has expired. Generate a new one in Devices."
								: caught instanceof VisionError
									? caught.message
									: "Pairing failed.",
						);
					}
				},
				(errors) => setError(errors.passphrase?.message ?? errors.confirm?.message ?? null),
			)}
		>
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.02em]">Pair this device</h1>
				<p className="text-muted-foreground text-sm">
					An administrator can generate a pairing code under Devices in AttendAI. The code works once and
					expires after 10 minutes.
				</p>
			</div>
			{error ? (
				<p
					role="alert"
					className="border-destructive/30 bg-absent-soft text-destructive rounded-md border px-3 py-2 text-sm"
				>
					{error}
				</p>
			) : null}
			<div className="space-y-1.5">
				<Label htmlFor="pair-code">Pairing code</Label>
				<Controller
					control={form.control}
					name="code"
					render={({ field }) => (
						<Input
							id="pair-code"
							{...field}
							onChange={(e) => field.onChange(e.target.value.toUpperCase())}
							placeholder="ABCD-1234"
							autoComplete="off"
							className="h-12 text-lg tracking-[0.12em]"
							required
						/>
					)}
				/>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="pair-name">Device name</Label>
				<Input id="pair-name" className="h-11" required {...form.register("name")} />
			</div>
			<div className="grid gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor="pair-pass">Device passphrase</Label>
					<Input
						id="pair-pass"
						type="password"
						className="h-11"
						autoComplete="new-password"
						required
						{...form.register("passphrase", {
							minLength: { value: 10, message: "Use a passphrase of at least 10 characters." },
						})}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor="pair-confirm">Repeat passphrase</Label>
					<Input
						id="pair-confirm"
						type="password"
						className="h-11"
						autoComplete="new-password"
						required
						{...form.register("confirm", {
							validate: (value, all) => value === all.passphrase || "The passphrases don't match.",
						})}
					/>
				</div>
			</div>
			<p className="text-muted-foreground text-xs">
				Nobody needs it day to day: the kiosk opens by itself. You'll only need it to recover check-ins if
				this device is ever revoked, so keep it somewhere safe. It is stored on this device only.
			</p>
			<Button type="submit" size="xl" className="w-full" disabled={pending}>
				{pending ? <Spinner /> : null}
				Pair device
			</Button>
		</form>
	);
}

function Unlock({ revoked, onUnlocked }: { revoked: boolean; onUnlocked: (revokedMode: boolean) => void }) {
	const [recoveryMode, setRecoveryMode] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [done, setDone] = useState<string | null>(null);
	const unlockForm = useForm({ defaultValues: { passphrase: "" } });
	const recoveryForm = useForm({ defaultValues: { code: "" } });
	const code = useWatch({ control: recoveryForm.control, name: "code" });

	if (recoveryMode) {
		const pending = recoveryForm.formState.isSubmitting;
		return (
			<form
				className="w-full max-w-md space-y-5"
				onSubmit={recoveryForm.handleSubmit(async (values) => {
					setError(null);
					try {
						const result = await vision<{ uploaded: number }>("/recovery", {
							json: { recoveryCode: values.code.trim() },
							token: "elevated",
						});
						setDone(`${result.uploaded} check-ins were sent for review. You can close this page.`);
					} catch (caught) {
						setError(caught instanceof VisionError ? caught.message : "Recovery failed.");
					}
				})}
			>
				<h1 className="text-2xl font-semibold tracking-[-0.02em]">Recover held check-ins</h1>
				<p className="text-muted-foreground text-sm">
					Enter the recovery code an administrator created for this device. The check-ins go to the review
					queue, where an administrator accepts or rejects them.
				</p>
				{done ? (
					<p className="border-present/30 bg-present-soft text-present rounded-md border px-3 py-2 text-sm">
						{done}
					</p>
				) : null}
				{error ? (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				) : null}
				<Controller
					control={recoveryForm.control}
					name="code"
					render={({ field }) => (
						<Input
							{...field}
							onChange={(e) => field.onChange(e.target.value.toUpperCase())}
							placeholder="Recovery code"
							className="h-12 text-lg tracking-[0.1em]"
							aria-label="Recovery code"
						/>
					)}
				/>
				<Button type="submit" size="xl" className="w-full" disabled={pending || !code}>
					{pending ? <Spinner /> : null}
					Send held check-ins
				</Button>
			</form>
		);
	}

	const pending = unlockForm.formState.isSubmitting;
	return (
		<form
			className="w-full max-w-md space-y-5"
			onSubmit={unlockForm.handleSubmit(async (values) => {
				setError(null);
				try {
					const token = await vision<{ token: string; scopes: string[]; expiresAt: string }>(
						"/kiosk/unlock",
						{
							json: { adminPassphrase: values.passphrase },
							token: "none",
						},
					);
					if (token.scopes.includes("recovery")) {
						setElevatedToken(token);
						setRecoveryMode(true);
						onUnlocked(true);
					} else {
						await saveKioskToken(token);
						onUnlocked(false);
					}
				} catch (caught) {
					setError(
						caught instanceof VisionError && caught.retryAfterSeconds
							? `Too many attempts. Try again in ${Math.ceil(caught.retryAfterSeconds / 60)} minutes.`
							: caught instanceof VisionError
								? caught.message
								: "Unlock failed.",
					);
				} finally {
					unlockForm.reset();
				}
			})}
		>
			{revoked ? (
				<div className="border-absent/30 bg-absent-soft flex gap-3 rounded-md border p-3 text-sm">
					<ShieldAlert className="text-absent size-5 shrink-0" aria-hidden />
					<p>
						This device has been revoked and can't take check-ins. Any check-ins it hadn't sent are held
						safely on it. Unlock with the device passphrase to recover them.
					</p>
				</div>
			) : null}
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.02em]">
					{revoked ? "Device revoked" : "Unlock the kiosk"}
				</h1>
				{!revoked ? (
					<p className="text-muted-foreground text-sm">
						Enter the device passphrase chosen when this device was paired.
					</p>
				) : null}
			</div>
			{error ? (
				<p role="alert" className="text-destructive text-sm">
					{error}
				</p>
			) : null}
			<div className="space-y-1.5">
				<Label htmlFor="unlock-pass">Device passphrase</Label>
				<Input
					id="unlock-pass"
					type="password"
					className="h-12"
					autoComplete="current-password"
					autoFocus
					required
					{...unlockForm.register("passphrase")}
				/>
			</div>
			<Button type="submit" size="xl" className="w-full" disabled={pending}>
				{pending ? <Spinner /> : null}
				Unlock
			</Button>
		</form>
	);
}

function checkinMessage(err: VisionError | null) {
	return err?.code === "no_active_session"
		? "There's no session open for check-in right now."
		: (err?.message ?? "Something went wrong.");
}

function KioskReady({ onLocked }: { onLocked: () => void }) {
	const queryClient = useQueryClient();
	const [screen, setScreen] = useState<Screen>({ kind: "ready" });
	const [code, setCode] = useState("");
	const [pin, setPin] = useState("");
	const [error, setError] = useState<string | null>(null);
	// A double tap would otherwise start a second camera check or spend a second PIN attempt.
	const identifying = useRef(false);
	const startingFace = useRef(false);
	const checkingPin = useRef(false);

	const status = useQuery({
		queryKey: ["vision-status"],
		queryFn: () => vision<KioskStatus>("/status"),
		refetchInterval: 5000,
		retry: false,
	});
	const sessions = useQuery({
		queryKey: ["vision-session"],
		queryFn: () => vision<{ current: KioskSession | null; next: KioskSession | null }>("/sessions/current"),
		refetchInterval: 10_000,
		retry: false,
	});

	useEffect(() => {
		const error = status.error ?? sessions.error;
		if (error instanceof VisionError && error.status === 401) onLocked();
	}, [status.error, sessions.error, onLocked]);

	const reset = useCallback(() => {
		setScreen({ kind: "ready" });
		setCode("");
		setPin("");
		setError(null);
	}, []);

	useEffect(() => {
		const ms =
			screen.kind === "result" ? RESULT_MS : screen.kind === "code" || screen.kind === "pin" ? IDLE_MS : 0;
		if (!ms) return;
		const timer = window.setTimeout(reset, ms);
		return () => window.clearTimeout(timer);
	}, [screen, reset]);

	const finish = useCallback(
		(result: CheckinResult, method: "face" | "pin" | "manual") => {
			setScreen({ kind: "result", result, method });
			void queryClient.invalidateQueries({ queryKey: ["vision-session"] });
			void queryClient.invalidateQueries({ queryKey: ["vision-status"] });
		},
		[queryClient],
	);

	const s = status.data;
	const brand = s?.branding;
	useEffect(() => {
		if (!s) return;
		void setKioskSetting(
			"brand",
			JSON.stringify({ branding: s.branding ?? null, organizationName: s.organizationName }),
		).catch(() => undefined);
	}, [s]);
	const session = sessions.data?.current ?? null;
	const next = sessions.data?.next ?? null;
	const tz = browserTimezone();
	const blocked = s && (!s.grant.valid || !s.clockTrusted || s.kioskLocked);

	const verify = useCallback(() => {
		if (screen.kind !== "face") return Promise.reject(new Error("no interaction"));
		return vision<CheckinResult>(`/checkin/face/${screen.interactionId}/verify`, {
			method: "POST",
			json: {},
		});
	}, [screen]);

	async function startIdentify() {
		if (identifying.current) return;
		identifying.current = true;
		setError(null);
		setCode("");
		try {
			const started = await vision<{ interactionId: string; streamTicket: string }>(
				"/checkin/face/identify",
				{
					json: {},
				},
			);
			setScreen({ kind: "face", code: null, ...started });
		} catch (caught) {
			const err = caught instanceof VisionError ? caught : null;
			if (err?.code === "camera_unavailable" || err?.code === "camera_busy") {
				setScreen({ kind: "code", method: "pin" });
				setError("The camera isn't available right now. Check in with your PIN or ask your tutor.");
				return;
			}
			setScreen({ kind: "code", method: "face" });
			setError(
				err?.code === "identify_unavailable" || err?.code === "face_unavailable"
					? "Enter your student code to check in."
					: checkinMessage(err),
			);
		} finally {
			identifying.current = false;
		}
	}

	async function submitCode(method: "face" | "pin") {
		setError(null);
		if (method === "pin") {
			setScreen({ kind: "pin" });
			return;
		}
		if (startingFace.current) return;
		startingFace.current = true;
		try {
			const started = await vision<{ interactionId: string; streamTicket: string }>("/checkin/face/start", {
				json: { studentCode: code },
			});
			setScreen({ kind: "face", code, ...started });
		} catch (caught) {
			const err = caught instanceof VisionError ? caught : null;
			setError(
				err?.code === "face_unavailable"
					? "Face check-in isn't set up for you on this device. Use your PIN, or ask a member of staff to enrol you here."
					: err?.code === "camera_unavailable" || err?.code === "camera_busy"
						? "The camera isn't available right now. Use your PIN or ask your tutor."
						: checkinMessage(err),
			);
		} finally {
			startingFace.current = false;
		}
	}

	async function submitPin() {
		if (checkingPin.current) return;
		checkingPin.current = true;
		setError(null);
		try {
			const result = await vision<CheckinResult>("/checkin/pin", { json: { studentCode: code, pin } });
			if (result.result === "rejected") {
				setError(REJECTIONS[result.reason] ?? "That didn't work. Try again.");
				setPin("");
				return;
			}
			finish(result, "pin");
		} catch (caught) {
			setPin("");
			setError(
				caught instanceof VisionError && caught.status === 423
					? "This kiosk is paused after too many wrong PINs. Ask a tutor to unlock it."
					: caught instanceof VisionError
						? caught.message
						: "Something went wrong.",
			);
		} finally {
			checkingPin.current = false;
		}
	}

	return (
		<div className="kiosk-brand bg-background flex h-svh flex-col overflow-hidden">
			<KioskTheme brand={brand} />
			<header
				data-brand-sidebar
				className="kiosk-header bg-surface flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-[clamp(1rem,3vw,2rem)] py-3"
			>
				<div className="flex items-center gap-2">
					<KioskLogo
						brand={brand}
						onDark={Boolean(brand?.sidebar && readableOn(brand.sidebar) === "#ffffff")}
					/>
					<div className="leading-tight">
						<p className="font-semibold">{brand?.appName ?? s?.organizationName ?? "AttendAI"}</p>
						<p className="text-muted-foreground text-xs">{s?.deviceName}</p>
					</div>
				</div>
				<div className="ml-auto flex items-center gap-3">
					<Clock timezone={tz} />
					<StatusBar status={s ?? null} />
				</div>
			</header>

			<main className="kiosk-main flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-[clamp(1rem,3vh,2rem)] overflow-y-auto px-[clamp(1rem,4vw,3rem)] py-[clamp(1rem,3vh,2rem)]">
				{blocked && screen.kind !== "staff" ? (
					<Protected>
						<BlockedNotice status={s} />
					</Protected>
				) : screen.kind === "ready" ? (
					<ReadyScreen
						session={session}
						next={next}
						timezone={tz}
						features={s?.features ?? { face: false, pin: true, manual: true }}
						welcome={brand?.welcome ?? null}
						onStart={(method) => (method === "face" ? startIdentify() : setScreen({ kind: "code", method }))}
					/>
				) : screen.kind === "code" ? (
					<div className="kiosk-protected flex w-full flex-col items-center gap-4">
						<h1 className="text-center text-[clamp(1.5rem,4vh,2.25rem)] font-semibold tracking-[-0.02em]">
							Enter your student code
						</h1>
						{error ? <ErrorLine message={error} /> : null}
						<Keypad
							value={code}
							onChange={(v) => {
								setCode(v);
								setError(null);
							}}
							maxLength={24}
							allowLetters
							label="Student code"
							submitLabel={screen.method === "face" ? "Continue to camera" : "Continue"}
							onSubmit={() => submitCode(screen.method)}
						/>
						<BackButton onClick={reset} />
					</div>
				) : screen.kind === "pin" ? (
					<div className="kiosk-protected flex w-full flex-col items-center gap-4">
						<h1 className="text-center text-[clamp(1.5rem,4vh,2.25rem)] font-semibold tracking-[-0.02em]">
							Enter your PIN
						</h1>
						{error ? <ErrorLine message={error} /> : null}
						<Keypad
							value={pin}
							onChange={setPin}
							masked
							maxLength={8}
							label="PIN"
							submitLabel="Check in"
							onSubmit={submitPin}
						/>
						<BackButton onClick={reset} />
					</div>
				) : screen.kind === "face" ? (
					<div className="kiosk-protected flex w-full flex-col items-center gap-4">
						<FaceCapture
							interactionId={screen.interactionId}
							streamTicket={screen.streamTicket}
							token="kiosk"
							title="Look at the camera"
							run={verify}
							onResult={(result) => {
								if (result.result === "rejected") {
									setScreen({ kind: "code", method: "face" });
									setError(REJECTIONS[result.reason] ?? "We couldn't confirm it's you.");
								} else finish(result, "face");
							}}
							onError={(err) => {
								setScreen({ kind: "code", method: "face" });
								setError(err.message);
							}}
						/>
						<div className="flex flex-wrap justify-center gap-3">
							{screen.code === null ? (
								<Button
									variant="outline"
									size="xl"
									onClick={() => setScreen({ kind: "code", method: "face" })}
								>
									Enter my code instead
								</Button>
							) : null}
							<Button
								variant="outline"
								size="xl"
								onClick={() =>
									screen.code === null
										? setScreen({ kind: "code", method: "pin" })
										: setScreen({ kind: "pin" })
								}
							>
								<Keyboard />
								Use my PIN instead
							</Button>
							<BackButton onClick={reset} />
						</div>
					</div>
				) : screen.kind === "result" ? (
					<Protected>
						<ResultScreen result={screen.result} timezone={tz} onDone={reset} />
					</Protected>
				) : (
					<Protected>
						<StaffPanel
							onClose={() => {
								reset();
								void queryClient.invalidateQueries();
							}}
						/>
					</Protected>
				)}
			</main>

			{screen.kind !== "staff" ? (
				<footer className="kiosk-protected flex items-center justify-end gap-3 px-[clamp(1rem,3vw,2rem)] py-2.5">
					<button
						type="button"
						onClick={() => setScreen({ kind: "staff" })}
						className="text-foreground hover:bg-muted focus-visible:ring-ring inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-sm outline-none focus-visible:ring-2"
					>
						<UserRoundCog className="size-4" />
						Staff
					</button>
				</footer>
			) : null}
		</div>
	);
}

/** The organisation theme for the kiosk page. themeCss only emits checked colours and known fonts. */
function KioskTheme({ brand }: { brand: KioskBranding | null | undefined }) {
	if (!brand) return null;
	const css = themeCss({
		primary: brand.colour,
		accent: brand.accent ?? null,
		sidebar: brand.sidebar ?? null,
		background: brand.background ?? null,
		headingFont: (brand.headingFont ?? null) as BrandFontId | null,
		bodyFont: (brand.bodyFont ?? null) as BrandFontId | null,
		radius: (brand.radius ?? null) as BrandRadius | null,
	});
	return (
		<>
			{css ? <style>{css}</style> : null}
			{brand.css ? <BrandCss css={brand.css} /> : null}
		</>
	);
}

/** The organisation's logo, picking the version that suits the background. AttendAI's mark only as a fallback. */
function KioskLogo({ brand, onDark }: { brand: KioskBranding | null | undefined; onDark: boolean }) {
	const src = onDark ? (brand?.logoDark ?? brand?.logo) : (brand?.logo ?? brand?.logoDark);
	if (!src) return <BrandMark className="size-7" />;
	// biome-ignore lint/performance/noImgElement: data URL from the signed roster, shown offline
	return <img src={src} alt="" className="kiosk-logo h-9 w-auto max-w-44 object-contain" />;
}

/**
 * Organisation CSS, already limited to cosmetic properties by the server and checked again by the
 * local service. @scope keeps it inside the kiosk and away from anything marked kiosk-protected.
 */
function BrandCss({ css }: { css: string }) {
	return (
		<style>{`@scope (.kiosk-brand) to (.kiosk-protected) {
${css}
}`}</style>
	);
}

/** Wraps controls that organisation CSS must never restyle. */
function Protected({ children }: { children: React.ReactNode }) {
	return <div className="kiosk-protected flex w-full flex-col items-center">{children}</div>;
}

function Clock({ timezone }: { timezone: string }) {
	const now = useNow(15_000);
	return <p className="tabular text-xl font-semibold">{formatTime(new Date(now), timezone)}</p>;
}

function StatusBar({ status }: { status: KioskStatus | null }) {
	if (!status) return null;
	const cameraOk = status.camera.status === "ready" || status.camera.status === "in_use";
	const showCamera = status.features.face || status.camera.status !== "not_configured";
	const pending = status.pendingCount;
	const waiting =
		pending > 0 ? ` ${pending} ${pending === 1 ? "check-in" : "check-ins"} waiting to sync.` : "";
	const items = [
		{
			key: "net",
			ok: status.online,
			icon: status.online ? Wifi : WifiOff,
			label: status.online
				? `Connected.${waiting}`
				: `Offline. Check-ins are saved on this device.${waiting}`,
		},
		...(showCamera
			? [
					{
						key: "camera",
						ok: cameraOk,
						icon: cameraOk ? Camera : CameraOff,
						label: cameraOk ? "Camera ready" : "Camera not available",
					},
				]
			: []),
	];
	return (
		<ul className="kiosk-protected flex items-center gap-3" aria-label="Device status">
			{items.map(({ key, ok, icon: Icon, label }) => (
				<li
					key={key}
					title={label}
					className={cn("grid size-9 place-items-center", ok ? "text-muted-foreground" : "text-late")}
				>
					<Icon className="size-6" aria-hidden />
					<span className="sr-only">{label}</span>
				</li>
			))}
		</ul>
	);
}

function ReadyScreen({
	session,
	next,
	timezone,
	features,
	welcome,
	onStart,
}: {
	session: KioskSession | null;
	next: KioskSession | null;
	timezone: string;
	features: KioskStatus["features"];
	welcome: string | null;
	onStart: (method: "face" | "pin") => void;
}) {
	if (!session) {
		return (
			<div className="max-w-xl space-y-3 text-center">
				<h1 className="text-[clamp(1.75rem,5vh,2.75rem)] font-semibold tracking-[-0.025em]">
					No session is open for check-in
				</h1>
				<p className="text-muted-foreground text-lg">
					{next
						? `Next: ${next.title}, ${formatTimeRange(next.startsAt, next.endsAt, timezone)}. Check-in opens shortly before it starts.`
						: "There's nothing more on this device's timetable today."}
				</p>
			</div>
		);
	}
	return (
		<div className="flex w-full max-w-3xl flex-col items-center gap-[clamp(1.25rem,4vh,2.5rem)]">
			{welcome ? (
				<p className="kiosk-welcome text-muted-foreground -mb-2 text-center text-[clamp(1rem,2.6vh,1.3rem)]">
					{welcome}
				</p>
			) : null}
			<h1 className="kiosk-title text-center text-[clamp(1.9rem,6vh,3.25rem)] leading-tight font-semibold tracking-[-0.03em]">
				Check in for {session.groupName ?? session.title}
			</h1>
			<div
				className={cn(
					"kiosk-protected grid w-full max-w-2xl gap-[clamp(0.75rem,2vh,1rem)]",
					features.face ? "sm:grid-cols-2" : "max-w-md",
				)}
			>
				{features.face ? (
					<button
						type="button"
						onClick={() => onStart("face")}
						className="bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:ring-ring flex min-h-[clamp(5.5rem,16vh,9rem)] items-center justify-center gap-3 rounded-xl px-6 text-[clamp(1.2rem,3.2vh,1.6rem)] font-semibold transition-[background-color,transform] duration-100 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]"
					>
						<ScanFace className="size-8" />
						Check in with my face
					</button>
				) : null}
				{features.pin ? (
					<button
						type="button"
						onClick={() => onStart("pin")}
						className={cn(
							"focus-visible:ring-ring flex min-h-[clamp(5.5rem,16vh,9rem)] items-center justify-center gap-3 rounded-xl px-6 text-[clamp(1.2rem,3.2vh,1.6rem)] font-semibold transition-[background-color,transform] duration-100 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
							features.face
								? "border-border-strong bg-surface hover:bg-muted border-2"
								: "bg-primary text-primary-foreground hover:bg-primary-hover",
						)}
					>
						<Keyboard className="size-8" />
						Check in with my PIN
					</button>
				) : null}
			</div>
			{features.manual ? (
				<p className="text-muted-foreground text-center">No PIN with you? Ask your tutor to check you in.</p>
			) : null}
		</div>
	);
}

function ResultScreen({
	result,
	timezone,
	onDone,
}: {
	result: CheckinResult;
	timezone: string;
	onDone: () => void;
}) {
	if (result.result !== "checked_in") return null;
	const late = result.status === "late";
	return (
		<button
			type="button"
			onClick={onDone}
			className="flex flex-col items-center gap-5 text-center outline-none"
			aria-live="assertive"
		>
			<span
				className={cn(
					"grid size-[clamp(5rem,14vh,7rem)] place-items-center rounded-full motion-safe:animate-[kiosk-pop_420ms_var(--ease-out)]",
					late ? "bg-late-soft text-late" : "bg-present-soft text-present",
				)}
			>
				{late ? (
					<Clock3 className="size-1/2" strokeWidth={2.25} />
				) : (
					<Check className="size-1/2" strokeWidth={2.75} />
				)}
			</span>
			<span className="text-[clamp(2rem,6.5vh,3.5rem)] font-semibold tracking-[-0.03em]">
				{result.alreadyCheckedIn
					? `You're already checked in, ${result.student.displayName}`
					: `Welcome, ${result.student.displayName}`}
			</span>
			<span className="text-muted-foreground text-[clamp(1.05rem,3vh,1.5rem)]">
				{late ? "Marked late" : "Marked present"} at {formatTime(result.checkedInAt, timezone)}
			</span>
		</button>
	);
}

function BlockedNotice({ status }: { status: KioskStatus | null | undefined }) {
	const reason = !status
		? ""
		: status.kioskLocked
			? "The kiosk is paused after too many wrong PINs. A tutor can unlock it from Staff."
			: !status.clockTrusted
				? "This computer's clock changed unexpectedly. Connect to the internet so the time can be checked."
				: "This device has been offline too long. Connect to the internet so it can renew its permission to take check-ins.";
	return (
		<div className="max-w-xl space-y-3 text-center">
			<ShieldAlert className="text-late mx-auto size-10" aria-hidden />
			<h1 className="text-[clamp(1.6rem,4.5vh,2.25rem)] font-semibold tracking-[-0.02em]">
				Check-in is paused
			</h1>
			<p className="text-muted-foreground text-lg">{reason}</p>
			<p className="text-muted-foreground text-sm">
				Check-ins already taken are safe and will sync when the device reconnects.
			</p>
		</div>
	);
}

function ErrorLine({ message }: { message: string }) {
	return (
		<p
			role="alert"
			className="border-late/40 bg-late-soft text-late max-w-md rounded-md border px-4 py-2.5 text-center font-medium"
		>
			{message}
		</p>
	);
}

function BackButton({ onClick }: { onClick: () => void }) {
	return (
		<Button variant="ghost" size="xl" onClick={onClick}>
			Cancel
		</Button>
	);
}
