"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import {
	Camera,
	Check,
	Expand,
	Lock,
	RefreshCw,
	ScanFace,
	ShieldCheck,
	Trash2,
	UserRoundCheck,
	X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import {
	type CheckinResult,
	getElevatedToken,
	REJECTIONS,
	setElevatedToken,
	VisionError,
	vision,
} from "@/lib/vision";

import { FaceCapture } from "./face-capture";
import { Keypad } from "./keypad";

type Scope = "staff" | "biometric_admin" | "device_admin";
type Token = { token: string; scopes: string[]; expiresAt: string; memberName?: string };
type Staff = { memberId: string; name: string; role: string };
type RosterStudent = {
	id: string;
	code: string;
	fullName: string;
	enrolled: boolean;
	biometricConsent: boolean;
	checkedIn: boolean;
};

const SCOPE_TEXT: Record<Scope, { title: string; detail: string }> = {
	staff: { title: "Check students in", detail: "Mark a student as present at this kiosk." },
	biometric_admin: {
		title: "Face enrolment",
		detail:
			"Enrol or remove face data for students who have agreed to it. Needs an internet connection to authorise.",
	},
	device_admin: {
		title: "Device settings",
		detail: "Camera, sync and the local check-in log. Owners and administrators only.",
	},
};

/**
 * Staff tools. Each area needs its own short-lived authorisation; the kiosk token alone opens none of them.
 */
export function StaffPanel({
	deviceId,
	online,
	onClose,
	onLock,
}: {
	deviceId: string | null;
	online: boolean;
	onClose: () => void;
	onLock: () => void;
}) {
	const [token, setToken] = useState<Token | null>(getElevatedToken());
	const [, tick] = useState(0);
	const [area, setArea] = useState<Scope | null>(null);

	useEffect(() => {
		const timer = window.setInterval(() => {
			const current = getElevatedToken();
			setToken(current);
			tick((n) => n + 1);
		}, 1000);
		return () => window.clearInterval(timer);
	}, []);

	const has = (scope: Scope) => Boolean(token?.scopes.includes(scope));
	const remaining = token
		? Math.max(0, Math.round((new Date(token.expiresAt).getTime() - Date.now()) / 1000))
		: 0;

	const close = useCallback(() => {
		void vision("/lock", { method: "POST", json: {}, token: "elevated" }).catch(() => undefined);
		setElevatedToken(null);
		onClose();
	}, [onClose]);

	return (
		<div className="flex w-full max-w-3xl flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="text-2xl font-semibold tracking-[-0.02em]">Staff</h2>
					<p className="text-muted-foreground text-sm">
						{token
							? `Signed in as ${token.memberName ?? "staff"}. Closes in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}.`
							: "Authorise yourself for the area you need. Access closes after five minutes."}
					</p>
				</div>
				<div className="flex gap-2">
					<Button variant="outline" size="lg" onClick={onLock}>
						<Lock />
						Lock kiosk
					</Button>
					<Button size="lg" onClick={close}>
						<X />
						Done
					</Button>
				</div>
			</div>

			{area === null ? (
				<div className="grid gap-3 sm:grid-cols-3">
					{(Object.keys(SCOPE_TEXT) as Scope[]).map((scope) => (
						<button
							key={scope}
							type="button"
							onClick={() => setArea(scope)}
							className="bg-surface hover:bg-muted focus-visible:ring-ring flex min-h-32 flex-col items-start gap-2 rounded-lg border p-4 text-left outline-none focus-visible:ring-2"
						>
							{scope === "staff" ? (
								<UserRoundCheck className="text-primary size-5" />
							) : scope === "biometric_admin" ? (
								<ScanFace className="text-primary size-5" />
							) : (
								<ShieldCheck className="text-primary size-5" />
							)}
							<span className="font-semibold">{SCOPE_TEXT[scope].title}</span>
							<span className="text-muted-foreground text-sm">{SCOPE_TEXT[scope].detail}</span>
							{has(scope) ? (
								<span className="text-present mt-auto inline-flex items-center gap-1 text-xs">
									<Check className="size-3.5" />
									Authorised
								</span>
							) : null}
						</button>
					))}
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
			) : has(area) ? (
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
			) : (
				<Authorise
					scope={area}
					deviceId={deviceId}
					online={online}
					onBack={() => setArea(null)}
					onToken={(next) => {
						setElevatedToken(next);
						setToken(next);
					}}
				/>
			)}
		</div>
	);
}

function Authorise({
	scope,
	deviceId,
	online,
	onBack,
	onToken,
}: {
	scope: Scope;
	deviceId: string | null;
	online: boolean;
	onBack: () => void;
	onToken: (token: Token) => void;
}) {
	const [mode, setMode] = useState<"choose" | "pin">("choose");
	const [staff, setStaff] = useState<Staff[] | null>(null);
	const [memberId, setMemberId] = useState("");
	const [pin, setPin] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function onlineGrant() {
		if (!deviceId) return;
		setPending(true);
		setError(null);
		try {
			const response = await fetch(`/api/v1/devices/${deviceId}/elevation`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				credentials: "same-origin",
				body: JSON.stringify({ scope }),
			});
			const payload = (await response.json().catch(() => null)) as
				| { data: { grant: string } }
				| { error: { code: string; message: string } }
				| null;
			if (!payload || "error" in payload) {
				const code = payload && "error" in payload ? payload.error.code : "error";
				setError(
					code === "unauthorized" || code === "no_active_organisation"
						? "Sign in to AttendAI on this device first, then try again."
						: code === "forbidden"
							? "Your role can't open this area. Ask an administrator."
							: (payload && "error" in payload && payload.error.message) || "Authorisation failed.",
				);
				return;
			}
			const token = await vision<Token>("/elevate", { json: { grant: payload.data.grant } });
			onToken(token);
		} catch (caught) {
			setError(
				caught instanceof VisionError ? caught.message : "Authorisation failed. Check the connection.",
			);
		} finally {
			setPending(false);
		}
	}

	return (
		<div className="bg-surface rounded-lg border p-4 sm:p-5">
			<button
				type="button"
				onClick={onBack}
				className="text-muted-foreground hover:text-foreground mb-4 text-sm"
			>
				Back to staff areas
			</button>
			<h3 className="text-lg font-semibold">{SCOPE_TEXT[scope].title}</h3>
			<p className="text-muted-foreground mb-4 text-sm">{SCOPE_TEXT[scope].detail}</p>
			{error ? (
				<p
					role="alert"
					className="border-destructive/30 bg-absent-soft text-destructive mb-4 rounded-md border px-3 py-2 text-sm"
				>
					{error}
				</p>
			) : null}
			{mode === "choose" ? (
				<div className="flex flex-wrap gap-3">
					<Button size="lg" disabled={!online || pending} onClick={onlineGrant}>
						{pending ? <Spinner /> : null}
						Authorise with my AttendAI account
					</Button>
					{scope === "staff" ? (
						<Button
							size="lg"
							variant="outline"
							onClick={async () => {
								setMode("pin");
								try {
									const result = await vision<{ staff: Staff[] }>("/staff");
									setStaff(result.staff);
								} catch {
									setStaff([]);
								}
							}}
						>
							Use my staff PIN
						</Button>
					) : null}
					{!online ? (
						<p className="text-muted-foreground w-full text-sm">
							This device is offline right now.{" "}
							{scope === "staff"
								? "You can still use a staff PIN."
								: "This area needs a connection to authorise."}
						</p>
					) : (
						<p className="text-muted-foreground w-full text-sm">
							Not signed in on this device?{" "}
							<Link href="/sign-in?next=/kiosk" className="text-primary underline-offset-4 hover:underline">
								Sign in
							</Link>{" "}
							and come back. Sign out again when you are done.
						</p>
					)}
				</div>
			) : (
				<div className="grid gap-5 sm:grid-cols-[1fr_22rem]">
					<div className="space-y-2">
						<label htmlFor="staff-member" className="text-sm font-medium">
							Who are you?
						</label>
						{staff === null ? (
							<Spinner />
						) : staff.length === 0 ? (
							<p className="text-muted-foreground text-sm">
								No staff on this device have set a kiosk PIN. Set one in your profile settings while online.
							</p>
						) : (
							<NativeSelect
								id="staff-member"
								value={memberId}
								onChange={(e) => setMemberId(e.target.value)}
								className="h-11 w-full"
							>
								<NativeSelectOption value="">Choose your name</NativeSelectOption>
								{staff.map((s) => (
									<NativeSelectOption key={s.memberId} value={s.memberId}>
										{s.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						)}
					</div>
					<Keypad
						value={pin}
						onChange={setPin}
						masked
						maxLength={8}
						label="Staff PIN"
						submitLabel={pending ? "Checking" : "Unlock"}
						onSubmit={async () => {
							if (!memberId) {
								setError("Choose your name first.");
								return;
							}
							setPending(true);
							setError(null);
							try {
								onToken(await vision<Token>("/elevate", { json: { memberId, pin } }));
							} catch (caught) {
								setError(caught instanceof VisionError ? caught.message : "That PIN didn't work.");
								setPin("");
							} finally {
								setPending(false);
							}
						}}
					/>
				</div>
			)}
		</div>
	);
}

function useRoster(q: string, purpose: "checkin" | "enrolment") {
	const [students, setStudents] = useState<RosterStudent[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const load = useCallback(async () => {
		try {
			const result = await vision<{ students: RosterStudent[] }>(
				`/students?purpose=${purpose}&q=${encodeURIComponent(q)}`,
				{
					token: "elevated",
				},
			);
			setStudents(result.students);
			setError(null);
		} catch (caught) {
			setError(caught instanceof VisionError ? caught.message : "Could not load students.");
		}
	}, [q, purpose]);
	useEffect(() => {
		void load();
	}, [load]);
	return { students, error, reload: load };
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
				Only enrol adults who have agreed to face verification. Consent is recorded in the student's profile.
				Face data stays on this device, encrypted, and is deleted if consent is withdrawn.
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

function DeviceTools() {
	const [cameras, setCameras] = useState<{ cameras: CameraOption[]; selected: number | null } | null>(null);
	const [events, setEvents] = useState<LocalEvent[] | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [syncing, setSyncing] = useState(false);

	const load = useCallback(async () => {
		try {
			const [cams, local] = await Promise.all([
				vision<{ cameras: CameraOption[]; selected: number | null }>("/cameras", { token: "elevated" }),
				vision<{ events: LocalEvent[] }>("/events/local", { token: "elevated" }),
			]);
			setCameras(cams);
			setEvents(local.events);
		} catch (caught) {
			setMessage(caught instanceof VisionError ? caught.message : "Couldn't load device details.");
		}
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	return (
		<div className="space-y-6">
			{message ? (
				<p className="text-sm" aria-live="polite">
					{message}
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
			<section className="space-y-2">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h3 className="font-semibold">Recent check-ins on this device</h3>
					<Button
						variant="outline"
						disabled={syncing}
						onClick={async () => {
							setSyncing(true);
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
							} finally {
								setSyncing(false);
							}
						}}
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
