"use client";

import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { Camera } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { FaceCapture } from "@/components/kiosk/face-capture";
import { ApiError, api } from "@/lib/api";
import {
	type CheckinResult,
	getElevatedToken,
	type Health,
	REJECTIONS,
	setElevatedToken,
	VisionError,
	vision,
} from "@/lib/vision";

type Token = { token: string; scopes: string[]; expiresAt: string };
type Capture = { interactionId: string; streamTicket: string };

type Local =
	| { kind: "checking" }
	| { kind: "elsewhere" }
	| { kind: "unpaired" }
	| { kind: "no_camera" }
	| { kind: "ready"; deviceId: string };

/**
 * Enrol a student's face from their profile. Face data never leaves the attendance device, so
 * this works only when the dashboard is open on the computer that runs the kiosk. The signed-in
 * member gets a short server-signed grant for that device, as they would at the kiosk.
 */
export function FaceEnrol({
	studentId,
	studentName,
	consent,
	archived,
}: {
	studentId: string;
	studentName: string;
	consent: boolean;
	archived: boolean;
}) {
	const router = useRouter();
	const [local, setLocal] = useState<Local>({ kind: "checking" });
	const [capture, setCapture] = useState<Capture | null>(null);
	const [pending, setPending] = useState(false);
	const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

	useEffect(() => {
		let cancelled = false;
		vision<Health>("/health", { token: "none" })
			.then((health) => {
				if (cancelled) return;
				if (!health.paired || health.revoked || !health.deviceId) setLocal({ kind: "unpaired" });
				else if (!health.ready.camera) setLocal({ kind: "no_camera" });
				else setLocal({ kind: "ready", deviceId: health.deviceId });
			})
			.catch(() => {
				if (!cancelled) setLocal({ kind: "elsewhere" });
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const finishSession = useCallback(() => {
		if (!getElevatedToken()) return;
		void vision("/lock", { method: "POST", json: {}, token: "elevated" }).catch(() => undefined);
		setElevatedToken(null);
	}, []);

	useEffect(() => finishSession, [finishSession]);

	const run = useCallback(
		() =>
			vision<CheckinResult>(`/enrol/${capture?.interactionId}/capture`, {
				method: "POST",
				json: {},
				token: "elevated",
			}),
		[capture?.interactionId],
	);

	async function start(deviceId: string) {
		setPending(true);
		setMessage(null);
		try {
			const { grant } = await api<{ grant: string }>(`/devices/${deviceId}/elevation`, {
				method: "POST",
				json: { scope: "biometric_admin" },
			});
			setElevatedToken(await vision<Token>("/elevate/grant", { json: { grant }, token: "none" }));
			setCapture(await vision<Capture>("/enrol/start", { json: { studentId }, token: "elevated" }));
		} catch (caught) {
			finishSession();
			setMessage({ tone: "error", text: startError(caught) });
		} finally {
			setPending(false);
		}
	}

	if (archived) return null;

	if (capture) {
		return (
			<div className="space-y-3">
				<FaceCapture
					interactionId={capture.interactionId}
					streamTicket={capture.streamTicket}
					token="elevated"
					title={`Enrolling ${studentName}`}
					run={run}
					onResult={(result) => {
						setCapture(null);
						finishSession();
						if (result.result === "enrolled") {
							setMessage({
								tone: "ok",
								text: `${studentName} is enrolled on this computer. The device list below updates after its next sync.`,
							});
							router.refresh();
						} else {
							setMessage({
								tone: "error",
								text: `Enrolment didn't finish. ${REJECTIONS[result.result === "rejected" ? result.reason : ""] ?? "Please try again."}`,
							});
						}
					}}
					onError={(err) => {
						setCapture(null);
						finishSession();
						setMessage({ tone: "error", text: err.message });
					}}
				/>
				<Button
					variant="outline"
					onClick={() => {
						setCapture(null);
						finishSession();
					}}
				>
					Cancel
				</Button>
			</div>
		);
	}

	return (
		<div className="space-y-2">
			{message ? (
				<p
					aria-live="polite"
					className={message.tone === "ok" ? "text-present text-sm" : "text-destructive text-sm"}
				>
					{message.text}
				</p>
			) : null}
			{local.kind === "checking" ? (
				<Spinner />
			) : local.kind === "ready" ? (
				consent ? (
					<Button disabled={pending} onClick={() => start(local.deviceId)}>
						{pending ? <Spinner /> : <Camera />}
						Enrol face on this computer
					</Button>
				) : (
					<p className="text-muted-foreground text-sm">
						Record their consent first, then you can enrol them here.
					</p>
				)
			) : (
				<p className="text-muted-foreground text-sm">
					{local.kind === "elsewhere"
						? "To enrol from here, open this page on the computer that runs the kiosk. Face data is stored on that device only."
						: local.kind === "unpaired"
							? "The attendance service on this computer isn't paired with your organisation yet."
							: "No camera is selected on this computer. Choose one at the kiosk under Staff, then Device settings."}
				</p>
			)}
		</div>
	);
}

function startError(caught: unknown): string {
	if (caught instanceof ApiError) {
		if (caught.code === "forbidden" || caught.code === "not_found")
			return "This computer's kiosk isn't an active device in your organisation, or your role can't enrol faces.";
		return caught.message;
	}
	if (caught instanceof VisionError) {
		if (caught.code === "consent_required")
			return "Their consent hasn't reached this device yet. Wait a minute and try again.";
		if (caught.code === "camera_busy")
			return "The camera is busy. Finish any check-in at the kiosk and try again.";
		return caught.message;
	}
	return "Couldn't start enrolment. Try again.";
}
