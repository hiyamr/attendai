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
import { Archive, ArchiveRestore, KeyRound, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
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
	archived,
}: {
	student: StudentRef;
	consent: boolean;
	archived: boolean;
}) {
	const router = useRouter();
	const canManage = useCan("consent.manage");
	const [recordOpen, setRecordOpen] = useState(false);
	const [withdrawOpen, setWithdrawOpen] = useState(false);
	const [withdrawNote, setWithdrawNote] = useState("");
	const noteId = useId();
	if (!canManage) return null;
	if (!consent) {
		if (archived) return null;
		return (
			<>
				<Button size="sm" variant="outline" onClick={() => setRecordOpen(true)}>
					Record consent
				</Button>
				<RecordConsentDialog open={recordOpen} onOpenChange={setRecordOpen} student={student} />
			</>
		);
	}
	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setWithdrawOpen(true)}>
				Withdraw consent
			</Button>
			<ConfirmDialog
				open={withdrawOpen}
				onOpenChange={(next) => {
					if (!next) setWithdrawNote("");
					setWithdrawOpen(next);
				}}
				title={`Withdraw face verification for ${student.name}?`}
				description="Their face data is deleted from each attendance device the next time that device syncs. Any face check-in captured after now is rejected. PIN and tutor check-in keep working."
				confirmLabel="Withdraw consent"
				destructive
				onConfirm={async () => {
					await api(`/students/${student.id}/consent`, {
						method: "POST",
						json: { action: "withdrawn", evidence: withdrawNote.trim() || undefined },
					});
					toast.success("Consent withdrawn. Devices remove the face data when they next sync.");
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
		</>
	);
}

function RecordConsentDialog({
	open,
	onOpenChange,
	student,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	student: StudentRef;
}) {
	const router = useRouter();
	const [confirmed, setConfirmed] = useState(false);
	const [evidence, setEvidence] = useState("");
	const [pending, setPending] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const ids = { check: useId(), evidence: useId() };

	function close(next: boolean) {
		if (!next) {
			setConfirmed(false);
			setEvidence("");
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
					onSubmit={async (event) => {
						event.preventDefault();
						if (!confirmed) {
							setFailure("Tick the box to confirm this person is an adult volunteer who has agreed.");
							return;
						}
						setPending(true);
						setFailure(null);
						try {
							await api(`/students/${student.id}/consent`, {
								method: "POST",
								json: { action: "granted", confirmAdult: true, evidence: evidence.trim() || undefined },
							});
							toast.success("Consent recorded. Enrol their face at a kiosk with a staff member present.");
							close(false);
							router.refresh();
						} catch (caught) {
							setFailure(errorMessage(caught));
						} finally {
							setPending(false);
						}
					}}
				>
					<DialogHeader>
						<DialogTitle>Record face verification consent</DialogTitle>
						<DialogDescription>
							Face verification is an experimental feature for adult volunteers only. Their face data stays on
							the attendance device and never reaches this workspace. They can withdraw at any time.
						</DialogDescription>
					</DialogHeader>
					{failure ? <FormAlert>{failure}</FormAlert> : null}
					<div className="flex items-start gap-3 rounded-md border px-3 py-3">
						<Checkbox
							id={ids.check}
							checked={confirmed}
							onCheckedChange={(next) => setConfirmed(Boolean(next))}
							className="mt-0.5"
						/>
						<Label htmlFor={ids.check} className="text-sm leading-snug font-normal">
							This person is an adult volunteer who has agreed to face verification
						</Label>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={ids.evidence}>Evidence note (optional)</Label>
						<Input
							id={ids.evidence}
							value={evidence}
							maxLength={200}
							onChange={(e) => setEvidence(e.target.value)}
							placeholder="For example, signed form in the office file"
						/>
					</div>
					<DialogFooter>
						<Button type="button" variant="ghost" onClick={() => close(false)} disabled={pending}>
							Cancel
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? <Spinner /> : null}
							Record consent
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
