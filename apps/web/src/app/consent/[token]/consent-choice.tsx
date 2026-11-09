"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { CircleCheck } from "lucide-react";
import { useId, useState } from "react";

type Answer = { consent: boolean; sharing: boolean };

async function answer(token: string, body: unknown): Promise<Answer> {
	const response = await fetch(`/api/v1/consent/${encodeURIComponent(token)}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	const payload = (await response.json().catch(() => null)) as
		| { data: Answer }
		| { error: { message: string } }
		| null;
	if (!response.ok || !payload || "error" in payload) {
		throw new Error(payload && "error" in payload ? payload.error.message : "That didn't work. Try again.");
	}
	return payload.data;
}

/** Nothing is ticked for them: agreeing takes two ticks and a button press. Sharing is a third, optional tick. */
export function ConsentChoice({
	token,
	initialConsent,
	initialSharing,
	sharingOffered,
	canGrant,
	expired,
	organisationName,
}: {
	token: string;
	initialConsent: boolean;
	initialSharing: boolean;
	sharingOffered: boolean;
	canGrant: boolean;
	expired: boolean;
	organisationName: string;
}) {
	const ids = { adult: useId(), understood: useId(), sharing: useId() };
	const [consent, setConsent] = useState(initialConsent);
	const [sharing, setSharing] = useState(initialSharing);
	const [wantSharing, setWantSharing] = useState(false);
	const [declined, setDeclined] = useState(false);
	const [adult, setAdult] = useState(false);
	const [understood, setUnderstood] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function send(body: unknown) {
		setPending(true);
		setError(null);
		try {
			const result = await answer(token, body);
			setConsent(result.consent);
			setSharing(result.sharing);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "That didn't work. Try again.");
		} finally {
			setPending(false);
		}
	}

	if (consent) {
		return (
			<div className="space-y-3 rounded-lg border p-4">
				<p className="text-present flex items-center gap-2 font-medium">
					<CircleCheck className="size-5" aria-hidden />
					You&apos;ve agreed to face check-in.
				</p>
				<p className="text-sm">
					A member of staff at {organisationName} will enrol your face on the kiosk. You can change your mind
					at any time on this page, and your PIN always works too.
				</p>
				{sharingOffered || sharing ? (
					<p className="text-sm">
						{sharing
							? `Your face template is also used on ${organisationName}'s other approved kiosks, so you only need to enrol once.`
							: "Your face template stays on the kiosk that enrols you."}
					</p>
				) : null}
				{error ? (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				) : null}
				<div className="flex flex-wrap gap-2">
					{sharing ? (
						<Button
							variant="outline"
							disabled={pending}
							onClick={() => send({ action: "sharing", sharing: false })}
						>
							Stop using it on other kiosks
						</Button>
					) : sharingOffered && canGrant ? (
						<Button
							variant="outline"
							disabled={pending}
							onClick={() => send({ action: "sharing", sharing: true })}
						>
							Also use it on other kiosks
						</Button>
					) : null}
					<Button variant="outline" disabled={pending} onClick={() => send({ action: "withdrawn" })}>
						{pending ? <Spinner /> : null}
						Withdraw my consent
					</Button>
				</div>
			</div>
		);
	}

	if (declined) {
		return (
			<div className="space-y-2 rounded-lg border p-4">
				<p className="font-medium">No problem. Nothing has been recorded.</p>
				<p className="text-sm">
					Keep checking in with your PIN. If you change your mind, ask a member of staff.
				</p>
			</div>
		);
	}

	if (!canGrant) {
		return (
			<div className="space-y-2 rounded-lg border p-4">
				<p className="font-medium">
					{expired ? "This link has expired." : "This link can't be used to agree."}
				</p>
				<p className="text-sm">
					If you&apos;d like to use face check-in, ask a member of staff for a new link.
				</p>
			</div>
		);
	}

	return (
		<form
			className="space-y-4 rounded-lg border p-4"
			onSubmit={(event) => {
				event.preventDefault();
				if (adult && understood) {
					void send({
						action: "granted",
						adult: true,
						understood: true,
						sharing: sharingOffered && wantSharing,
					});
				}
			}}
		>
			<div className="flex items-start gap-3">
				<Checkbox
					id={ids.adult}
					checked={adult}
					onCheckedChange={(next) => setAdult(Boolean(next))}
					className="mt-0.5"
				/>
				<Label htmlFor={ids.adult} className="text-sm leading-snug font-normal">
					I am 18 or over.
				</Label>
			</div>
			<div className="flex items-start gap-3">
				<Checkbox
					id={ids.understood}
					checked={understood}
					onCheckedChange={(next) => setUnderstood(Boolean(next))}
					className="mt-0.5"
				/>
				<Label htmlFor={ids.understood} className="text-sm leading-snug font-normal">
					I&apos;ve read the above and I agree to {organisationName} keeping a face template of me on their
					attendance kiosk so I can check in by face.
				</Label>
			</div>
			{sharingOffered ? (
				<div className="flex items-start gap-3 border-t pt-4">
					<Checkbox
						id={ids.sharing}
						checked={wantSharing}
						onCheckedChange={(next) => setWantSharing(Boolean(next))}
						className="mt-0.5"
					/>
					<Label htmlFor={ids.sharing} className="text-sm leading-snug font-normal">
						Optional: also use it on {organisationName}&apos;s other approved kiosks, so I only need to enrol
						once.
					</Label>
				</div>
			) : null}
			{error ? (
				<p role="alert" className="text-destructive text-sm">
					{error}
				</p>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button type="submit" disabled={pending || !adult || !understood}>
					{pending ? <Spinner /> : null}I agree
				</Button>
				<Button type="button" variant="ghost" disabled={pending} onClick={() => setDeclined(true)}>
					No thanks
				</Button>
			</div>
		</form>
	);
}
