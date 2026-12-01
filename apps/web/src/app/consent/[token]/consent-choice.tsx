"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { api, errorMessage } from "@/lib/api";

type Answer = { consent: boolean; sharing: boolean };

const answer = (token: string, json: unknown) =>
	api<Answer>(`/consent/${encodeURIComponent(token)}`, { method: "POST", json });

// The submit button stays disabled until both are ticked, so these need no message.
const ticked = z.boolean().refine(Boolean);
const schema = z.object({ adult: ticked, understood: ticked, wantSharing: z.boolean() });
type Values = z.infer<typeof schema>;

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
	const [declined, setDeclined] = useState(false);
	const [changing, startTransition] = useTransition();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<Values>({
		resolver: zodResolver(schema),
		defaultValues: { adult: false, understood: false, wantSharing: false },
	});
	const [adult, understood] = useWatch({ control: form.control, name: ["adult", "understood"] });
	const pending = changing || form.formState.isSubmitting;

	async function send(body: unknown) {
		setError(null);
		try {
			const result = await answer(token, body);
			setConsent(result.consent);
			setSharing(result.sharing);
		} catch (caught) {
			setError(errorMessage(caught));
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
							onClick={() => startTransition(() => send({ action: "sharing", sharing: false }))}
						>
							Stop using it on other kiosks
						</Button>
					) : sharingOffered && canGrant ? (
						<Button
							variant="outline"
							disabled={pending}
							onClick={() => startTransition(() => send({ action: "sharing", sharing: true }))}
						>
							Also use it on other kiosks
						</Button>
					) : null}
					<Button
						variant="outline"
						disabled={pending}
						onClick={() => startTransition(() => send({ action: "withdrawn" }))}
					>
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
			onSubmit={form.handleSubmit((values) =>
				send({
					action: "granted",
					adult: true,
					understood: true,
					sharing: sharingOffered && values.wantSharing,
				}),
			)}
		>
			<div className="flex items-start gap-3">
				<Controller
					control={form.control}
					name="adult"
					render={({ field }) => (
						<Checkbox
							id={ids.adult}
							checked={field.value}
							onCheckedChange={(next) => field.onChange(Boolean(next))}
							className="mt-0.5"
						/>
					)}
				/>
				<Label htmlFor={ids.adult} className="text-sm leading-snug font-normal">
					I am 18 or over.
				</Label>
			</div>
			<div className="flex items-start gap-3">
				<Controller
					control={form.control}
					name="understood"
					render={({ field }) => (
						<Checkbox
							id={ids.understood}
							checked={field.value}
							onCheckedChange={(next) => field.onChange(Boolean(next))}
							className="mt-0.5"
						/>
					)}
				/>
				<Label htmlFor={ids.understood} className="text-sm leading-snug font-normal">
					I&apos;ve read the above and I agree to {organisationName} keeping a face template of me on their
					attendance kiosk so I can check in by face.
				</Label>
			</div>
			{sharingOffered ? (
				<div className="flex items-start gap-3 border-t pt-4">
					<Controller
						control={form.control}
						name="wantSharing"
						render={({ field }) => (
							<Checkbox
								id={ids.sharing}
								checked={field.value}
								onCheckedChange={(next) => field.onChange(Boolean(next))}
								className="mt-0.5"
							/>
						)}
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
