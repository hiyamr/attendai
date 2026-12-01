"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
	Camera,
	Check,
	Expand,
	RefreshCw,
	ScanFace,
	ShieldCheck,
	Trash2,
	UserRoundCheck,
	X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import {
	type CheckinResult,
	getElevatedToken,
	lockVision,
	REJECTIONS,
	setElevatedToken,
	VisionError,
	vision,
} from "@/lib/vision";

import { FaceCapture } from "./face-capture";

type Area = "staff" | "biometric_admin" | "device_admin";
type Token = { token: string; scopes: string[]; expiresAt: string; memberName?: string };
type RosterStudent = {
	id: string;
	code: string;
	fullName: string;
	enrolled: boolean;
	biometricConsent: boolean;
	checkedIn: boolean;
};

const AREAS: Record<Area, { title: string; detail: string; icon: typeof ScanFace }> = {
	staff: {
		title: "Check students in",
		detail: "Mark a student as present at this kiosk.",
		icon: UserRoundCheck,
	},
	biometric_admin: {
		title: "Face enrolment",
		detail: "Enrol or remove face data for students who have agreed to it.",
		icon: ScanFace,
	},
	device_admin: {
		title: "Device settings",
		detail: "Camera, sync and the local check-in log.",
		icon: ShieldCheck,
	},
};

/** How long the passphrase prompt waits for input before going back to the check-in screen. */
const PROMPT_IDLE_MS = 45_000;

/**
 * Staff tools. Each person opens them with their own kiosk passphrase, every time, so the device
 * records who did what. They close again after five minutes, and being signed in to AttendAI in
 * this browser does not open them.
 */
export function StaffPanel({ onClose }: { onClose: () => void }) {
	const [token, setToken] = useState<Token | null>(getElevatedToken());
	const [, tick] = useState(0);
	const [area, setArea] = useState<Area | null>(null);
	const hadToken = useRef(token !== null);

	const close = useCallback(() => {
		void lockVision("elevated");
		onClose();
	}, [onClose]);

	// The kiosk can swap this panel out (service blip, kiosk lock) without Done being pressed.
	useEffect(
		() => () => {
			void lockVision("elevated");
		},
		[],
	);

	useEffect(() => {
		const timer = window.setInterval(() => {
			const current = getElevatedToken();
			setToken(current);
			tick((n) => n + 1);
			// Access ran out: go back to the check-in screen rather than leave staff tools half open.
			if (hadToken.current && current === null) onClose();
		}, 1000);
		return () => window.clearInterval(timer);
	}, [onClose]);

	if (!token) {
		return (
			<StaffUnlock
				onCancel={onClose}
				onToken={(next) => {
					setElevatedToken(next);
					hadToken.current = true;
					setToken(next);
				}}
			/>
		);
	}

	const remaining = Math.max(0, Math.round((new Date(token.expiresAt).getTime() - Date.now()) / 1000));

	return (
		<div className="flex w-full max-w-3xl flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="text-2xl font-semibold tracking-[-0.02em]">Staff</h2>
					<p className="text-muted-foreground text-sm">
						{token.memberName ? `Signed in as ${token.memberName}. ` : ""}Closes in{" "}
						{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}. Press Done when you
						finish.
					</p>
				</div>
				<div className="flex gap-2">
					<Button size="lg" onClick={close}>
						<X />
						Done
					</Button>
				</div>
			</div>

			{area === null ? (
				<div className="grid gap-3 sm:grid-cols-3">
					{(Object.keys(AREAS) as Area[])
						.filter((key) => token.scopes.includes(key))
						.map((key) => {
							const { title, detail, icon: Icon } = AREAS[key];
							return (
								<button
									key={key}
									type="button"
									onClick={() => setArea(key)}
									className="bg-surface hover:bg-muted focus-visible:ring-ring flex min-h-32 flex-col items-start gap-2 rounded-lg border p-4 text-left outline-none focus-visible:ring-2"
								>
									<Icon className="text-primary size-5" />
									<span className="font-semibold">{title}</span>
									<span className="text-muted-foreground text-sm">{detail}</span>
								</button>
							);
						})}
					{token.scopes.includes("device_admin") ? null : (
						<p className="text-muted-foreground text-sm sm:col-span-3">
							Device settings are for owners and administrators.
						</p>
					)}
					<button
						type="button"
						onClick={() => {
							if (document.fullscreenElement) void document.exitFullscreen();
							else void document.documentElement.requestFullscreen().catch(() => undefined);
						}}
						className="bg-surface hover:bg-muted focus-visible:ring-ring flex items-center gap-2 rounded-lg border border-dashed p-4 text-left text-sm outline-none focus-visible:ring-2 sm:col-span-3"
					>
						<Expand className="size-4" />
						Toggle full screen
					</button>
				</div>
			) : (
				<div className="bg-surface rounded-lg border p-4 sm:p-5">
					<button
						type="button"
						onClick={() => setArea(null)}
						className="text-muted-foreground hover:text-foreground mb-4 text-sm"
					>
						Back to staff areas
					</button>
					{area === "staff" ? <ManualCheckin /> : null}
					{area === "biometric_admin" ? <Enrolment /> : null}
					{area === "device_admin" ? <DeviceTools /> : null}
				</div>
			)}
		</div>
	);
}

function StaffUnlock({ onCancel, onToken }: { onCancel: () => void; onToken: (token: Token) => void }) {
	const [error, setError] = useState<string | null>(null);
	// No zod here: it would add about 30 KB to the kiosk for two plain text fields.
	const form = useForm({ defaultValues: { staffCode: "", passphrase: "" } });
	const [staffCode, passphrase] = useWatch({ control: form.control, name: ["staffCode", "passphrase"] });
	const pending = form.formState.isSubmitting;
	const idleTimer = useRef(0);

	// Go back to the check-in screen if nobody types for a while. Any keystroke restarts the wait.
	const restartIdle = useCallback(() => {
		window.clearTimeout(idleTimer.current);
		idleTimer.current = window.setTimeout(onCancel, PROMPT_IDLE_MS);
	}, [onCancel]);
	useEffect(() => {
		restartIdle();
		return () => window.clearTimeout(idleTimer.current);
	}, [restartIdle]);

	return (
		<form
			className="w-full max-w-md space-y-5"
			onSubmit={form.handleSubmit(async (values) => {
				setError(null);
				try {
					onToken(
						await vision<Token>("/elevate", {
							json: { staffCode: values.staffCode.trim(), passphrase: values.passphrase },
							token: "kiosk",
						}),
					);
				} catch (caught) {
					setError(
						caught instanceof VisionError && caught.retryAfterSeconds
							? `Too many attempts. Try again in ${Math.ceil(caught.retryAfterSeconds / 60)} minutes.`
							: caught instanceof VisionError
								? caught.message
								: "That didn't work. Try again.",
					);
				} finally {
					form.setValue("passphrase", "");
					restartIdle();
				}
			})}
		>
			<div className="space-y-1.5">
				<h2 className="text-2xl font-semibold tracking-[-0.02em]">Staff only</h2>
				<p className="text-muted-foreground text-sm">
					Enter your staff ID and passphrase. You&apos;ll find your staff ID in AttendAI under Settings, then
					Profile.
				</p>
			</div>
			{error ? (
				<p role="alert" className="text-destructive text-sm">
					{error}
				</p>
			) : null}
			<div className="space-y-1.5">
				<Label htmlFor="staff-code">Staff ID</Label>
				<Controller
					control={form.control}
					name="staffCode"
					render={({ field }) => (
						<Input
							id="staff-code"
							{...field}
							onChange={(e) => {
								field.onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
								setError(null);
								restartIdle();
							}}
							className="tabular h-12 font-mono text-lg tracking-[0.08em]"
							autoComplete="off"
							autoCapitalize="characters"
							inputMode="text"
							maxLength={12}
							required
						/>
					)}
				/>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="staff-pass">Passphrase</Label>
				<Input
					id="staff-pass"
					type="password"
					className="h-12"
					autoComplete="off"
					required
					{...form.register("passphrase", { onChange: restartIdle })}
				/>
			</div>
			<div className="flex flex-wrap gap-3">
				<Button
					type="submit"
					size="xl"
					className="flex-1"
					disabled={pending || !passphrase || staffCode.length < 4}
				>
					{pending ? <Spinner /> : null}
					Open staff tools
				</Button>
				<Button type="button" variant="ghost" size="xl" onClick={onCancel}>
					Cancel
				</Button>
			</div>
		</form>
	);
}

// Fetch on every open and every search as before, and keep no student names once the panel closes.
const KIOSK_QUERY = { staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false } as const;

function useRoster(q: string, purpose: "checkin" | "enrolment") {
	const roster = useQuery({
		...KIOSK_QUERY,
		queryKey: ["kiosk-roster", purpose, q],
		queryFn: () =>
			vision<{ students: RosterStudent[] }>(`/students?purpose=${purpose}&q=${encodeURIComponent(q)}`, {
				token: "elevated",
			}),
		// Keep showing the last list while the next search loads.
		placeholderData: keepPreviousData,
	});
	const error = roster.error
		? roster.error instanceof VisionError
			? roster.error.message
			: "Could not load students."
		: null;
	return { students: roster.data?.students ?? null, error, reload: () => roster.refetch() };
}

function ManualCheckin() {
	const [q, setQ] = useState("");
	const { students, error, reload } = useRoster(q, "checkin");
	const [busy, setBusy] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	return (
		<div className="space-y-3">
			<Input
				placeholder="Search this session's students"
				value={q}
				onChange={(e) => setQ(e.target.value)}
				className="h-11"
				aria-label="Search students"
			/>
			{message ? (
				<p className="text-present text-sm" aria-live="polite">
					{message}
				</p>
			) : null}
			{error ? <p className="text-destructive text-sm">{error}</p> : null}
			<ul className="max-h-[50vh] divide-y overflow-y-auto rounded-md border">
				{students?.length === 0 ? (
					<li className="text-muted-foreground px-3 py-4 text-sm">No students expected right now.</li>
				) : null}
				{students?.map((s) => (
					<li key={s.id} className="flex items-center gap-3 px-3 py-2">
						<span className="flex-1">
							<span className="block font-medium">{s.fullName}</span>
							<span className="text-muted-foreground tabular text-xs">{s.code}</span>
						</span>
						{s.checkedIn ? (
							<span className="text-present inline-flex items-center gap-1 text-sm">
								<Check className="size-4" />
								Checked in
							</span>
						) : (
							<Button
								size="lg"
								disabled={busy !== null}
								onClick={async () => {
									setBusy(s.id);
									try {
										const result = await vision<CheckinResult>("/checkin/manual", {
											json: { studentId: s.id },
											token: "elevated",
										});
										setMessage(
											result.result === "checked_in"
												? `${result.student.displayName} checked in.`
												: (REJECTIONS[result.result === "rejected" ? result.reason : ""] ??
														"Not checked in."),
										);
										await reload();
									} catch (caught) {
										setMessage(caught instanceof VisionError ? caught.message : "Check-in failed.");
									} finally {
										setBusy(null);
									}
								}}
							>
								{busy === s.id ? <Spinner /> : null}
								Check in
							</Button>
						)}
					</li>
				))}
			</ul>
		</div>
	);
}

function Enrolment() {
	const [q, setQ] = useState("");
	const { students, error, reload } = useRoster(q, "enrolment");
	const [capture, setCapture] = useState<{
		student: RosterStudent;
		interactionId: string;
		streamTicket: string;
	} | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [removing, setRemoving] = useState<RosterStudent | null>(null);

	const run = useCallback(
		() =>
			vision<CheckinResult>(`/enrol/${capture?.interactionId}/capture`, {
				method: "POST",
				json: {},
				token: "elevated",
			}),
		[capture?.interactionId],
	);

	if (capture) {
		return (
			<div className="space-y-3">
				<FaceCapture
					interactionId={capture.interactionId}
					streamTicket={capture.streamTicket}
					token="elevated"
					title={`Enrolling ${capture.student.fullName}`}
					run={run}
					onResult={(result) => {
						setCapture(null);
						setMessage(
							result.result === "enrolled"
								? `${capture.student.fullName} is enrolled on this device.`
								: `Enrolment didn't finish: ${REJECTIONS[result.result === "rejected" ? result.reason : ""] ?? "please try again."}`,
						);
						void reload();
					}}
					onError={(err) => {
						setCapture(null);
						setMessage(err.message);
					}}
				/>
				<Button variant="outline" size="lg" onClick={() => setCapture(null)}>
					Cancel
				</Button>
			</div>
		);
	}

	return (
		<div className="space-y-3">
			<p className="text-muted-foreground rounded-md border border-dashed px-3 py-2 text-sm">
				Only students who have agreed themselves, on their consent link or a signed form, can be enrolled.
				Face data stays on this device, encrypted, and is deleted if they withdraw.
			</p>
			<Input
				placeholder="Search students"
				value={q}
				onChange={(e) => setQ(e.target.value)}
				className="h-11"
				aria-label="Search students"
			/>
			{message ? (
				<p className="text-sm" aria-live="polite">
					{message}
				</p>
			) : null}
			{error ? <p className="text-destructive text-sm">{error}</p> : null}
			<ul className="max-h-[45vh] divide-y overflow-y-auto rounded-md border">
				{students?.map((s) => (
					<li key={s.id} className="flex items-center gap-3 px-3 py-2">
						<span className="flex-1">
							<span className="block font-medium">{s.fullName}</span>
							<span className="text-muted-foreground text-xs">
								{s.biometricConsent
									? s.enrolled
										? "Enrolled on this device"
										: "Consent recorded, not enrolled"
									: "No consent recorded"}
							</span>
						</span>
						{s.enrolled ? (
							<Button variant="destructive-outline" onClick={() => setRemoving(s)}>
								<Trash2 />
								Remove
							</Button>
						) : (
							<Button
								disabled={!s.biometricConsent}
								onClick={async () => {
									setMessage(null);
									try {
										const started = await vision<{ interactionId: string; streamTicket: string }>(
											"/enrol/start",
											{
												json: { studentId: s.id },
												token: "elevated",
											},
										);
										setCapture({ student: s, ...started });
									} catch (caught) {
										setMessage(caught instanceof VisionError ? caught.message : "Couldn't start the camera.");
									}
								}}
							>
								<Camera />
								Enrol
							</Button>
						)}
					</li>
				))}
			</ul>
			<ConfirmDialog
				open={removing !== null}
				onOpenChange={(open) => !open && setRemoving(null)}
				title="Remove face data?"
				description={`${removing?.fullName ?? "This student"} will need to use a PIN or ask a tutor until they enrol again.`}
				confirmLabel="Remove"
				destructive
				onConfirm={async () => {
					if (!removing) return;
					await vision(`/enrol/${removing.id}`, { method: "DELETE", token: "elevated" });
					setMessage(`Face data removed for ${removing.fullName}.`);
					await reload();
				}}
			/>
		</div>
	);
}

type CameraOption = { index: number; name: string; available: boolean };
type LocalEvent = {
	eventId: string;
	studentDisplayName: string;
	method: string;
	capturedAt: string;
	status: string;
	outcome: string | null;
	reason: string | null;
};

type SharingInfo = { enabled: boolean; shared: number; pending: number; fingerprint: string };

function DeviceTools() {
	const [message, setMessage] = useState<string | null>(null);
	const [syncing, startSync] = useTransition();
	const details = useQuery({
		...KIOSK_QUERY,
		queryKey: ["kiosk-device-tools"],
		queryFn: async () => {
			const [cameras, local, sharing] = await Promise.all([
				vision<{ cameras: CameraOption[]; selected: number | null }>("/cameras", { token: "elevated" }),
				vision<{ events: LocalEvent[] }>("/events/local", { token: "elevated" }),
				vision<SharingInfo>("/sharing", { token: "elevated" }).catch(() => null),
			]);
			return { cameras, events: local.events, sharing };
		},
	});
	const cameras = details.data?.cameras ?? null;
	const events = details.data?.events ?? null;
	const sharing = details.data?.sharing ?? null;
	const load = () => details.refetch();
	const shown =
		message ??
		(details.error
			? details.error instanceof VisionError
				? details.error.message
				: "Couldn't load device details."
			: null);

	return (
		<div className="space-y-6">
			{shown ? (
				<p className="text-sm" aria-live="polite">
					{shown}
				</p>
			) : null}
			<section className="space-y-2">
				<h3 className="font-semibold">Camera</h3>
				{cameras ? (
					<NativeSelect
						aria-label="Camera"
						value={cameras.selected === null ? "" : String(cameras.selected)}
						className="h-11 w-full max-w-sm"
						onChange={async (e) => {
							try {
								await vision("/camera", {
									method: "PUT",
									json: { index: Number(e.target.value) },
									token: "elevated",
								});
								setMessage("Camera updated.");
								await load();
							} catch (caught) {
								setMessage(caught instanceof VisionError ? caught.message : "Couldn't change the camera.");
							}
						}}
					>
						<NativeSelectOption value="" disabled>
							Choose a camera
						</NativeSelectOption>
						{cameras.cameras.map((c) => (
							<NativeSelectOption key={c.index} value={String(c.index)} disabled={!c.available}>
								{c.name}
								{c.available ? "" : " (not available)"}
							</NativeSelectOption>
						))}
					</NativeSelect>
				) : (
					<Spinner />
				)}
			</section>
			{sharing ? (
				<section className="space-y-1.5">
					<h3 className="font-semibold">Face templates from other kiosks</h3>
					<p className="text-sm">
						Key fingerprint{" "}
						<span className="bg-muted rounded px-1.5 py-0.5 font-mono text-sm tracking-wide">
							{sharing.fingerprint}
						</span>
					</p>
					<p className="text-muted-foreground text-sm">
						{sharing.enabled
							? `Approved for sharing. ${sharing.shared} shared ${sharing.shared === 1 ? "template" : "templates"} on this kiosk${sharing.pending ? `, ${sharing.pending} waiting to send` : ""}.`
							: "Not receiving shared templates. To approve this kiosk, check that this fingerprint matches the one on the Devices page."}
					</p>
				</section>
			) : null}
			<section className="space-y-2">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h3 className="font-semibold">Recent check-ins on this device</h3>
					<Button
						variant="outline"
						disabled={syncing}
						onClick={() =>
							startSync(async () => {
								try {
									const result = await vision<{ pushed: number; pulled: boolean; error: string | null }>(
										"/sync",
										{ method: "POST", json: {}, token: "elevated" },
									);
									setMessage(
										result.error
											? `Sync didn't finish: ${result.error}`
											: `Synced. ${result.pushed} check-ins sent.`,
									);
									await load();
								} catch (caught) {
									setMessage(caught instanceof VisionError ? caught.message : "Sync failed.");
								}
							})
						}
					>
						{syncing ? <Spinner /> : <RefreshCw />}
						Sync now
					</Button>
				</div>
				<ul className="max-h-[40vh] divide-y overflow-y-auto rounded-md border text-sm">
					{events?.length === 0 ? (
						<li className="text-muted-foreground px-3 py-4">Nothing recorded yet.</li>
					) : null}
					{events?.map((e) => (
						<li key={e.eventId} className="flex flex-wrap items-center gap-x-3 px-3 py-2">
							<span className="text-muted-foreground tabular w-14">
								{new Date(e.capturedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
							</span>
							<span className="flex-1">{e.studentDisplayName}</span>
							<span className="text-muted-foreground">{e.method}</span>
							<span
								className={cn(
									"rounded-[5px] border px-1.5 text-xs",
									e.status === "sent"
										? "border-present/30 text-present"
										: e.status === "pending"
											? "text-pending border-dashed"
											: "border-absent/30 text-absent",
								)}
							>
								{e.status === "sent"
									? "Sent"
									: e.status === "pending"
										? "Waiting to send"
										: e.status === "quarantined"
											? "Held"
											: "Not applied"}
							</span>
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}
