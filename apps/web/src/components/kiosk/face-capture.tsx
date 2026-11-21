"use client";

import { cn } from "@attendai/ui/lib/utils";
import { useEffect, useRef, useState } from "react";

import {
	bearerFor,
	type CheckinResult,
	type Feedback,
	HINTS,
	registerCaptureCancel,
	VISION_URL,
	VisionError,
	vision,
} from "@/lib/vision";

/**
 * Shows the camera preview for one deliberate check-in or enrolment and reports the result.
 * The camera belongs to the local service; the browser only receives a short-lived preview stream.
 */
export function FaceCapture({
	interactionId,
	streamTicket,
	run,
	token,
	onResult,
	onError,
	title,
}: {
	interactionId: string;
	streamTicket: string;
	run: () => Promise<CheckinResult>;
	token: "kiosk" | "elevated";
	onResult: (result: CheckinResult) => void;
	onError: (error: VisionError) => void;
	title: string;
}) {
	const [feedback, setFeedback] = useState<Feedback | null>(null);
	const [streamFailed, setStreamFailed] = useState(false);
	// One check per interaction. The effect below can run more than once for the same interaction
	// (React remounts components in development, and parents re-render), so the check is started
	// once and cancelled only when the screen has really gone away.
	const startedFor = useRef<string | null>(null);
	const finished = useRef(false);
	const alive = useRef(false);
	const pendingCancel = useRef(0);
	const bearer = useRef<string | undefined>(undefined);
	const handlers = useRef({ run, onResult, onError });
	handlers.current = { run, onResult, onError };

	useEffect(() => {
		window.clearTimeout(pendingCancel.current);
		alive.current = true;
		const cancel = async () => {
			if (finished.current) return;
			finished.current = true;
			alive.current = false;
			await vision(`/interactions/${interactionId}/cancel`, {
				method: "POST",
				json: {},
				bearer: bearer.current,
			});
		};
		const unregister = registerCaptureCancel(cancel);
		if (startedFor.current !== interactionId) {
			startedFor.current = interactionId;
			finished.current = false;
			// Kept from the start: staff tools clear the shared token on close, before this cancel goes out.
			bearer.current = bearerFor(token);
			handlers.current
				.run()
				.then((result) => {
					finished.current = true;
					if (alive.current) handlers.current.onResult(result);
				})
				.catch((error: unknown) => {
					finished.current = true;
					if (!alive.current) return;
					handlers.current.onError(
						error instanceof VisionError
							? error
							: new VisionError(0, "unknown_error", "Something went wrong during the check."),
					);
				});
		}
		let timer = 0;
		const poll = async () => {
			if (finished.current || !alive.current) return;
			try {
				setFeedback(await vision<Feedback>(`/interactions/${interactionId}/feedback`, { token }));
			} catch {
				// The verify call reports the real outcome; feedback is best effort.
			}
			timer = window.setTimeout(poll, 300);
		};
		void poll();
		return () => {
			window.clearTimeout(timer);
			// Wait a moment before cancelling: an immediate remount picks the same check back up.
			pendingCancel.current = window.setTimeout(() => {
				alive.current = false;
				unregister();
				void cancel().catch(() => undefined);
			}, 200);
		};
	}, [interactionId, token]);

	const hint = feedback?.hint ? (HINTS[feedback.hint] ?? "Look at the camera") : "Look at the camera";
	const ready = feedback?.state === "ready" || feedback?.state === "verifying";

	return (
		<div className="flex w-full flex-col items-center gap-4">
			<h2 className="text-[clamp(1.25rem,3.4vh,1.75rem)] font-semibold tracking-[-0.02em]">{title}</h2>
			<div className="border-border-strong relative aspect-[4/3] w-full max-w-[34rem] overflow-hidden rounded-xl border-2 bg-black">
				{streamFailed ? (
					<div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/80">
						The camera preview isn't available, but the check is still running. Look straight at the camera.
					</div>
				) : (
					// biome-ignore lint/performance/noImgElement: MJPEG preview from the local service cannot go through next/image
					<img
						src={`${VISION_URL}/stream?ticket=${encodeURIComponent(streamTicket)}`}
						alt="Live camera preview"
						className="h-full w-full scale-x-[-1] object-cover"
						onError={() => setStreamFailed(true)}
					/>
				)}
				<svg
					aria-hidden
					viewBox="0 0 400 300"
					className="absolute inset-0 h-full w-full"
					preserveAspectRatio="none"
				>
					<defs>
						<mask id="oval-cut">
							<rect width="400" height="300" fill="white" />
							<ellipse cx="200" cy="145" rx="88" ry="112" fill="black" />
						</mask>
					</defs>
					<rect width="400" height="300" fill="black" fillOpacity="0.45" mask="url(#oval-cut)" />
					<ellipse
						cx="200"
						cy="145"
						rx="88"
						ry="112"
						fill="none"
						strokeWidth="3"
						className={cn(
							"transition-[stroke] duration-200",
							ready ? "stroke-[var(--group-moss)]" : "stroke-white/80",
						)}
						strokeDasharray={ready ? undefined : "8 7"}
					/>
				</svg>
				{feedback?.progress ? (
					<div className="absolute inset-x-6 bottom-4 h-1.5 overflow-hidden rounded-full bg-white/25">
						<div
							className="h-full rounded-full bg-white transition-[width] duration-200"
							style={{ width: `${Math.round(feedback.progress * 100)}%` }}
						/>
					</div>
				) : null}
			</div>
			<p aria-live="polite" className="min-h-8 text-center text-[clamp(1.05rem,2.8vh,1.375rem)] font-medium">
				{hint}
			</p>
		</div>
	);
}
