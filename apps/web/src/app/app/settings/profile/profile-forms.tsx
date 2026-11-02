"use client";

import { PASSPHRASE_MAX_LENGTH, PASSPHRASE_MIN_LENGTH, validateKioskPassphrase } from "@attendai/shared/pin";
import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

import { Panel, SaveActions } from "../_components/settings-ui";

export function NameForm({ name, email }: { name: string; email: string }) {
	const router = useRouter();
	const [value, setValue] = useState(name);
	const [saved, setSaved] = useState(name);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const trimmed = value.trim();
	const dirty = trimmed !== saved;
	const invalid = trimmed.length === 0;

	return (
		<form
			id="profile-name"
			onSubmit={async (e) => {
				e.preventDefault();
				if (!dirty || invalid) return;
				setPending(true);
				setError(null);
				const result = await authClient.updateUser({ name: trimmed });
				setPending(false);
				if (result.error) {
					setError(result.error.message ?? "Your name could not be saved. Try again.");
					return;
				}
				setSaved(trimmed);
				setValue(trimmed);
				toast.success("Name saved");
				router.refresh();
			}}
		>
			<Panel
				title="Your details"
				footer={
					<SaveActions
						dirty={dirty}
						pending={pending}
						disabled={invalid}
						onDiscard={() => setValue(saved)}
						form="profile-name"
					/>
				}
			>
				<div className="grid max-w-md gap-4">
					<TextField
						label="Full name"
						value={value}
						onChange={(e) => setValue(e.target.value)}
						maxLength={100}
						autoComplete="name"
						error={invalid ? "Enter your name." : undefined}
					/>
					<TextField
						label="Email"
						type="email"
						value={email}
						readOnly
						disabled
						hint="You can't change your email address in this version. Ask an owner to invite your new address if you need to switch."
					/>
				</div>
				{error ? (
					<div className="mt-4">
						<FormAlert>{error}</FormAlert>
					</div>
				) : null}
			</Panel>
		</form>
	);
}

export function KioskPassphraseForm({
	hasPassphrase,
	staffCode,
}: {
	hasPassphrase: boolean;
	staffCode: string | null;
}) {
	const router = useRouter();
	const [editing, setEditing] = useState(!hasPassphrase);
	const [passphrase, setPassphrase] = useState("");
	const [confirm, setConfirm] = useState("");
	const [errors, setErrors] = useState<{ passphrase?: string; confirm?: string; form?: string }>({});
	const [pending, setPending] = useState(false);
	const [removeOpen, setRemoveOpen] = useState(false);

	const showForm = editing || !hasPassphrase;

	async function save(e: React.FormEvent) {
		e.preventDefault();
		const problem = validateKioskPassphrase(passphrase);
		if (problem) {
			setErrors({ passphrase: problem });
			return;
		}
		if (passphrase !== confirm) {
			setErrors({ confirm: "The two passphrases don't match." });
			return;
		}
		setPending(true);
		setErrors({});
		try {
			await api("/me/kiosk-passphrase", { method: "PUT", json: { passphrase } });
			toast.success(hasPassphrase ? "Kiosk passphrase changed" : "Kiosk passphrase set");
			setPassphrase("");
			setConfirm("");
			setEditing(false);
			router.refresh();
		} catch (caught) {
			setErrors({ form: errorMessage(caught) });
		} finally {
			setPending(false);
		}
	}

	return (
		<Panel
			title="Kiosk passphrase"
			description="Your own passphrase for the staff tools on a kiosk. Each person has their own, so the kiosk records who checked students in, enrolled a face or changed a setting. It works without the internet too."
		>
			{showForm ? (
				<form onSubmit={save} className="space-y-4" noValidate>
					<div className="grid max-w-xl gap-4 sm:grid-cols-2">
						<TextField
							label={hasPassphrase ? "New passphrase" : "Passphrase"}
							type="password"
							autoComplete="new-password"
							maxLength={PASSPHRASE_MAX_LENGTH}
							value={passphrase}
							onChange={(e) => setPassphrase(e.target.value)}
							error={errors.passphrase}
							hint={`At least ${PASSPHRASE_MIN_LENGTH} characters. A few words together works well.`}
						/>
						<TextField
							label="Repeat passphrase"
							type="password"
							autoComplete="new-password"
							maxLength={PASSPHRASE_MAX_LENGTH}
							value={confirm}
							onChange={(e) => setConfirm(e.target.value)}
							error={errors.confirm}
						/>
					</div>
					<p className="text-muted-foreground text-xs">
						Don&apos;t share it. Paired devices pick up a new passphrase straight away when you next open the
						staff tools, or at their next sync.
					</p>
					{errors.form ? <FormAlert>{errors.form}</FormAlert> : null}
					<div className="flex flex-wrap gap-2">
						<Button type="submit" disabled={pending || passphrase.length === 0}>
							{pending ? <Spinner /> : null}
							{hasPassphrase ? "Change passphrase" : "Set passphrase"}
						</Button>
						{hasPassphrase ? (
							<Button
								type="button"
								variant="ghost"
								onClick={() => {
									setEditing(false);
									setPassphrase("");
									setConfirm("");
									setErrors({});
								}}
							>
								Cancel
							</Button>
						) : null}
					</div>
				</form>
			) : (
				<div className="space-y-4">
					{staffCode ? <KioskIdRow staffCode={staffCode} /> : null}
					<div className="flex flex-wrap items-center justify-between gap-3">
						<p className="text-sm">You have a kiosk passphrase.</p>
						<div className="flex gap-2">
							<Button variant="outline" onClick={() => setEditing(true)}>
								Change passphrase
							</Button>
							<Button variant="destructive-outline" onClick={() => setRemoveOpen(true)}>
								Remove
							</Button>
						</div>
					</div>
				</div>
			)}
			<ConfirmDialog
				open={removeOpen}
				onOpenChange={setRemoveOpen}
				title="Remove your kiosk passphrase?"
				description="You won't be able to open the staff tools on a kiosk until you set a new one. Devices drop it at their next sync."
				confirmLabel="Remove passphrase"
				destructive
				onConfirm={async () => {
					await api("/me/kiosk-passphrase", { method: "DELETE" });
					toast.success("Kiosk passphrase removed");
					setEditing(true);
					router.refresh();
				}}
			/>
		</Panel>
	);
}

/** The ID a staff member types at the kiosk with their passphrase. They can change it. */
function KioskIdRow({ staffCode }: { staffCode: string }) {
	const router = useRouter();
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState(staffCode);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	if (!editing) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5">
				<p className="text-sm">
					Your kiosk ID is <span className="tabular font-mono text-base font-semibold">{staffCode}</span>.
					Type it with your passphrase to open the staff tools.
				</p>
				<Button variant="outline" size="sm" onClick={() => setEditing(true)}>
					Change ID
				</Button>
			</div>
		);
	}
	return (
		<form
			className="space-y-3 rounded-md border px-3 py-3"
			noValidate
			onSubmit={async (event) => {
				event.preventDefault();
				setPending(true);
				setError(null);
				try {
					await api("/me/kiosk-passphrase", { method: "PATCH", json: { staffCode: value } });
					toast.success("Kiosk ID changed");
					setEditing(false);
					router.refresh();
				} catch (caught) {
					setError(errorMessage(caught));
				} finally {
					setPending(false);
				}
			}}
		>
			<TextField
				label="Kiosk ID"
				value={value}
				maxLength={12}
				onChange={(e) => setValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
				error={error ?? undefined}
				hint="4 to 12 letters or numbers. It has to be unique in your organisation."
			/>
			<div className="flex gap-2">
				<Button type="submit" size="sm" disabled={pending || value.length < 4}>
					{pending ? <Spinner /> : null}
					Save ID
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					onClick={() => {
						setEditing(false);
						setValue(staffCode);
						setError(null);
					}}
				>
					Cancel
				</Button>
			</div>
		</form>
	);
}
