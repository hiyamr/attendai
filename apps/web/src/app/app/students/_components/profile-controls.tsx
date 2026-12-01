"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@attendai/ui/components/dialog";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, ArchiveRestore, KeyRound, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { encode } from "uqr";
import { z } from "zod";
import { ButtonLink } from "@/components/app/button-link";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useCan } from "@/components/app/org-context";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { archiveCopy } from "./archive-copy";
import { PinDialog } from "./pin-dialog";

type StudentRef = { id: string; name: string };

export function ProfileActions({
	student,
	archived,
	hasPin,
}: {
	student: StudentRef;
	archived: boolean;
	hasPin: boolean;
}) {
	const router = useRouter();
	const canEdit = useCan("students.write");
	const canPin = useCan("students.pin");
	const canArchive = useCan("students.archive");
	const [pinOpen, setPinOpen] = useState(false);
	const [archiveOpen, setArchiveOpen] = useState(false);
	const copy = archiveCopy(student.name, archived);

	return (
		<>
			{canEdit && !archived ? (
				<ButtonLink variant="outline" href={`/app/students/${student.id}/edit` as never}>
					<Pencil />
					Edit
				</ButtonLink>
			) : null}
			{canPin && !archived ? (
				<Button variant="outline" onClick={() => setPinOpen(true)}>
					<KeyRound />
					{hasPin ? "Reset PIN" : "Set PIN"}
				</Button>
			) : null}
			{canArchive ? (
				<Button variant={archived ? "default" : "outline"} onClick={() => setArchiveOpen(true)}>
					{archived ? <ArchiveRestore /> : <Archive />}
					{archived ? "Restore" : "Archive"}
				</Button>
			) : null}
			<PinDialog
				open={pinOpen}
				onOpenChange={setPinOpen}
				studentId={student.id}
				name={student.name}
				hasPin={hasPin}
			/>
			<ConfirmDialog
				open={archiveOpen}
				onOpenChange={setArchiveOpen}
				title={copy.title}
				description={copy.description}
				confirmLabel={copy.confirm}
				destructive={!archived}
				onConfirm={async () => {
					await api(`/students/${student.id}/archive`, { method: "POST", json: { archived: !archived } });
					toast.success(archived ? `${student.name} is active again.` : `${student.name} has been archived.`);
					router.refresh();
				}}
			/>
		</>
	);
}

export function PinControls({
	student,
	hasPin,
	archived,
}: {
	student: StudentRef;
	hasPin: boolean;
	archived: boolean;
}) {
	const router = useRouter();
	const canPin = useCan("students.pin");
	const [open, setOpen] = useState(false);
	const [removeOpen, setRemoveOpen] = useState(false);
	if (!canPin || archived) return null;
	return (
		<div className="flex flex-wrap gap-2">
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				{hasPin ? "Reset PIN" : "Set PIN"}
			</Button>
			{hasPin ? (
				<Button size="sm" variant="ghost" onClick={() => setRemoveOpen(true)}>
					Remove PIN
				</Button>
			) : null}
			<PinDialog
				open={open}
				onOpenChange={setOpen}
				studentId={student.id}
				name={student.name}
				hasPin={hasPin}
			/>
			<ConfirmDialog
				open={removeOpen}
				onOpenChange={setRemoveOpen}
				title={`Remove ${student.name}'s PIN?`}
				description="They will not be able to check in with a PIN until you set a new one. Face verification, if they use it, and tutor check-in still work."
				confirmLabel="Remove PIN"
				destructive
				onConfirm={async () => {
					await api(`/students/${student.id}/pin`, { method: "DELETE" });
					toast.success("PIN removed.");
					router.refresh();
				}}
			/>
		</div>
	);
}

export function ConsentControls({
	student,
	consent,
	sharing = false,
	sharingOffered = false,
	archived,
	hasEmail = false,
	askOnOpen = false,
}: {
	student: StudentRef;
	consent: boolean;
	/** Their consent also covers the organisation's other kiosks. */
	sharing?: boolean;
	/** The organisation shares templates between kiosks. */
	sharingOffered?: boolean;
	archived: boolean;
	hasEmail?: boolean;
	/** Opens the "Ask for consent" dialog straight away, used right after adding a student. */
	askOnOpen?: boolean;
}) {
	const router = useRouter();
	const canManage = useCan("consent.manage");
	const [askOpen, setAskOpen] = useState(askOnOpen && !consent && !archived);
	const [recordOpen, setRecordOpen] = useState(false);
	const [sharingFormOpen, setSharingFormOpen] = useState(false);
	const [stopSharingOpen, setStopSharingOpen] = useState(false);
	const [withdrawOpen, setWithdrawOpen] = useState(false);
	const [withdrawNote, setWithdrawNote] = useState("");
	const noteId = useId();
	if (!canManage) return null;
	if (!consent) {
		if (archived) return null;
		return (
			<div className="flex flex-wrap gap-2">
				<Button size="sm" onClick={() => setAskOpen(true)}>
					Ask for consent
				</Button>
				<Button size="sm" variant="ghost" onClick={() => setRecordOpen(true)}>
					Record a paper form
				</Button>
				<AskConsentDialog open={askOpen} onOpenChange={setAskOpen} student={student} hasEmail={hasEmail} />
				<RecordConsentDialog
					open={recordOpen}
					onOpenChange={setRecordOpen}
					student={student}
					sharingOffered={sharingOffered}
				/>
			</div>
		);
	}
	return (
		<div className="flex flex-wrap gap-2">
			{sharing ? (
				<Button size="sm" variant="ghost" onClick={() => setStopSharingOpen(true)}>
					Stop sharing
				</Button>
			) : sharingOffered && !archived ? (
				<Button size="sm" variant="ghost" onClick={() => setSharingFormOpen(true)}>
					Record sharing form
				</Button>
			) : null}
			<Button size="sm" variant="outline" onClick={() => setWithdrawOpen(true)}>
				Withdraw consent
			</Button>
			<RecordConsentDialog
				open={sharingFormOpen}
				onOpenChange={setSharingFormOpen}
				student={student}
				sharingOffered
				sharingOnly
			/>
			<ConfirmDialog
				open={stopSharingOpen}
				onOpenChange={setStopSharingOpen}
				title={`Stop using ${student.name}'s face template on other kiosks?`}
				description="The shared copy is deleted from the server now, and other kiosks delete theirs at their next sync. The kiosk that enrolled them keeps it, and face check-in stays on there."
				confirmLabel="Stop sharing"
				destructive
				onConfirm={async () => {
					await api(`/students/${student.id}/consent`, {
						method: "POST",
						json: { action: "withdrawn", scope: "sharing" },
					});
					toast.success("Sharing stopped. Other kiosks delete their copy at their next sync.");
					router.refresh();
				}}
			/>
			<ConfirmDialog
				open={withdrawOpen}
				onOpenChange={(next) => {
					if (!next) setWithdrawNote("");
					setWithdrawOpen(next);
				}}
				title={`Withdraw face check-in for ${student.name}?`}
				description="Devices that are online delete their face data within a few minutes. An offline device stops using it after 24 hours and deletes it when it reconnects. PIN and tutor check-in keep working."
				confirmLabel="Withdraw consent"
				destructive
				onConfirm={async () => {
					await api(`/students/${student.id}/consent`, {
						method: "POST",
						json: { action: "withdrawn", evidence: withdrawNote.trim() || undefined },
					});
					toast.success("Consent withdrawn. Online devices delete the face data within a few minutes.");
					router.refresh();
				}}
			>
				<div className="space-y-1.5">
					<Label htmlFor={noteId}>Note (optional)</Label>
					<Input
						id={noteId}
						value={withdrawNote}
						maxLength={200}
						onChange={(e) => setWithdrawNote(e.target.value)}
						placeholder="For example, asked by email on 3 March"
					/>
				</div>
			</ConfirmDialog>
		</div>
	);
}

/** A QR code drawn as SVG squares, so no markup is injected. */
function QrCode({ value, label }: { value: string; label: string }) {
	const { data, size } = encode(value, { border: 2 });
	return (
		<svg
			viewBox={`0 0 ${size} ${size}`}
			className="size-48 rounded bg-white p-1"
			role="img"
			aria-label={label}
			shapeRendering="crispEdges"
		>
			<title>{label}</title>
			{data.flatMap((row, y) =>
				row.map((on, x) =>
					on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#000" /> : null,
				),
			)}
		</svg>
	);
}

function AskConsentDialog({
	open,
	onOpenChange,
	student,
	hasEmail,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	student: StudentRef;
	hasEmail: boolean;
}) {
	const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
	const [busy, startTransition] = useTransition();
	const [sending, setSending] = useState<"link" | "email">("link");
	const pending = busy ? sending : null;
	const [failure, setFailure] = useState<string | null>(null);

	function create(email: boolean) {
		setSending(email ? "email" : "link");
		startTransition(async () => {
			setFailure(null);
			try {
				const result = await api<{ url: string; expiresAt: string; emailed: boolean }>(
					`/students/${student.id}/consent-link`,
					{ method: "POST", json: { email } },
				);
				setLink(result);
				if (result.emailed) toast.success(`Consent link emailed to ${student.name}.`);
			} catch (caught) {
				setFailure(errorMessage(caught));
			}
		});
	}

	function close(next: boolean) {
		if (!next) {
			setLink(null);
			setFailure(null);
		}
		onOpenChange(next);
	}

	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Ask {student.name} about face check-in</DialogTitle>
					<DialogDescription>
						They read what it involves and choose for themselves, on their own phone or on this computer. You
						can&apos;t agree on their behalf. The same link lets them withdraw later.
					</DialogDescription>
				</DialogHeader>
				{failure ? <FormAlert>{failure}</FormAlert> : null}
				{link ? (
					<div className="grid justify-items-center gap-3">
						<QrCode value={link.url} label={`Consent link for ${student.name}`} />
						<p className="text-muted-foreground text-center text-sm">
							Ask them to scan this with their phone camera. The link works until{" "}
							{new Date(link.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.
						</p>
						<div className="flex w-full gap-2">
							<Input readOnly value={link.url} aria-label="Consent link" className="font-mono text-xs" />
							<Button
								type="button"
								variant="outline"
								onClick={async () => {
									await navigator.clipboard.writeText(link.url).catch(() => undefined);
									toast.success("Link copied");
								}}
							>
								Copy
							</Button>
						</div>
					</div>
				) : (
					<p className="text-sm">
						Creating a link replaces any earlier one that hasn&apos;t been used. Consent given this way shows
						in their history as given by the student.
					</p>
				)}
				<DialogFooter>
					{link ? (
						<Button type="button" onClick={() => close(false)}>
							Done
						</Button>
					) : (
						<>
							{hasEmail ? (
								<Button
									type="button"
									variant="outline"
									disabled={pending !== null}
									onClick={() => create(true)}
								>
									{pending === "email" ? <Spinner /> : null}
									Email it to them
								</Button>
							) : null}
							<Button type="button" disabled={pending !== null} onClick={() => create(false)}>
								{pending === "link" ? <Spinner /> : null}
								Show a QR code
							</Button>
						</>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

// One message at a time, in the order a reader fixes them.
const recordSchema = z
	.object({ confirmed: z.boolean(), covers: z.boolean(), evidence: z.string().trim() })
	.superRefine((v, ctx) => {
		if (!v.confirmed)
			ctx.addIssue({
				code: "custom",
				path: ["confirmed"],
				message: "Tick the box to confirm you have their signed form.",
			});
		else if (v.evidence.length < 3)
			ctx.addIssue({
				code: "custom",
				path: ["evidence"],
				message: "Add a reference so the form can be found later.",
			});
	});

function RecordConsentDialog({
	open,
	onOpenChange,
	student,
	sharingOffered = false,
	sharingOnly = false,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	student: StudentRef;
	sharingOffered?: boolean;
	/** They already consented to face check-in; this form adds the organisation's other kiosks. */
	sharingOnly?: boolean;
}) {
	const router = useRouter();
	const [failure, setFailure] = useState<string | null>(null);
	const form = useForm<z.infer<typeof recordSchema>>({
		resolver: zodResolver(recordSchema),
		defaultValues: { confirmed: false, covers: false, evidence: "" },
	});
	const { errors, isSubmitting: pending } = form.formState;
	const problem = errors.confirmed?.message ?? errors.evidence?.message;
	const ids = { check: useId(), covers: useId(), evidence: useId() };

	function close(next: boolean) {
		if (!next) {
			form.reset();
			setFailure(null);
		}
		onOpenChange(next);
	}

	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogContent className="sm:max-w-md">
				<form
					noValidate
					className="grid gap-4"
					onSubmit={form.handleSubmit(async ({ covers, evidence }) => {
						setFailure(null);
						try {
							await api(`/students/${student.id}/consent`, {
								method: "POST",
								json: sharingOnly
									? { action: "granted", scope: "sharing", evidence }
									: {
											action: "granted",
											confirmAdult: true,
											evidence,
											coversSharing: sharingOffered && covers,
										},
							});
							toast.success(
								sharingOnly
									? "Sharing recorded from their signed form."
									: "Consent recorded from their signed form.",
							);
							close(false);
							router.refresh();
						} catch (caught) {
							setFailure(errorMessage(caught));
						}
					})}
				>
					<DialogHeader>
						<DialogTitle>
							{sharingOnly ? "Record a signed sharing form" : "Record a signed consent form"}
						</DialogTitle>
						<DialogDescription>
							{sharingOnly
								? `Only use this if ${student.name} has signed a form agreeing to their face template being used on your other kiosks. Otherwise, send them a new consent link so they can choose for themselves.`
								: `Only use this if ${student.name} has signed a paper form agreeing to face check-in. Otherwise, use "Ask for consent" so they can choose for themselves.`}
						</DialogDescription>
					</DialogHeader>
					{failure || problem ? <FormAlert>{failure ?? problem}</FormAlert> : null}
					<div className="flex items-start gap-3 rounded-md border px-3 py-3">
						<Controller
							control={form.control}
							name="confirmed"
							render={({ field }) => (
								<Checkbox
									id={ids.check}
									checked={field.value}
									onCheckedChange={(next) => field.onChange(Boolean(next))}
									className="mt-0.5"
								/>
							)}
						/>
						<Label htmlFor={ids.check} className="text-sm leading-snug font-normal">
							{sharingOnly
								? "I have their signed form agreeing to use on our other kiosks"
								: "I have their signed form, and they are 18 or over"}
						</Label>
					</div>
					{sharingOffered && !sharingOnly ? (
						<div className="flex items-start gap-3 rounded-md border px-3 py-3">
							<Controller
								control={form.control}
								name="covers"
								render={({ field }) => (
									<Checkbox
										id={ids.covers}
										checked={field.value}
										onCheckedChange={(next) => field.onChange(Boolean(next))}
										className="mt-0.5"
									/>
								)}
							/>
							<Label htmlFor={ids.covers} className="text-sm leading-snug font-normal">
								The form also agrees to their face template being used on our other approved kiosks. Leave
								this unticked if it doesn&apos;t say so.
							</Label>
						</div>
					) : null}
					<div className="space-y-1.5">
						<Label htmlFor={ids.evidence}>Form reference</Label>
						<Input
							id={ids.evidence}
							maxLength={200}
							placeholder="For example, form 2026-031 in the office file"
							{...form.register("evidence")}
						/>
					</div>
					<DialogFooter>
						<Button type="button" variant="ghost" onClick={() => close(false)} disabled={pending}>
							Cancel
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? <Spinner /> : null}
							{sharingOnly ? "Record sharing" : "Record consent"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
