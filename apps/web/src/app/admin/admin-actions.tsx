"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { errorMessage, request } from "@/lib/api";

const adminApi = <T,>(path: string, init: { method?: string; json?: unknown } = {}) =>
	request<T>(`/api/admin${path}`, { method: "POST", ...init });

const checkSchema = z.object({ password: z.string().min(1) });

/** The second password check before the console opens. Lasts 30 minutes. */
export function AdminCheckForm({ name }: { name: string }) {
	const router = useRouter();
	const id = useId();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof checkSchema>>({
		resolver: zodResolver(checkSchema),
		defaultValues: { password: "" },
	});
	const password = useWatch({ control: form.control, name: "password" });
	const { isSubmitting } = form.formState;
	return (
		<form
			className="mx-auto max-w-sm space-y-4 py-10"
			onSubmit={form.handleSubmit(async (values) => {
				setError(null);
				try {
					await adminApi("/check", { json: values });
					router.refresh();
				} catch (caught) {
					setError(errorMessage(caught));
				} finally {
					form.reset();
				}
			})}
		>
			<div className="space-y-1">
				<h1 className="text-xl font-semibold tracking-[-0.02em]">Confirm it&apos;s you, {name}</h1>
				<p className="text-muted-foreground text-sm">
					Enter your password again to open the service admin console. It stays open for 30 minutes.
				</p>
			</div>
			{error ? (
				<p role="alert" className="text-destructive text-sm">
					{error}
				</p>
			) : null}
			<div className="space-y-1.5">
				<Label htmlFor={id}>Password</Label>
				<Input
					id={id}
					type="password"
					autoComplete="current-password"
					required
					{...form.register("password")}
				/>
			</div>
			<Button type="submit" className="w-full" disabled={isSubmitting || !password}>
				{isSubmitting ? <Spinner /> : null}
				Open the console
			</Button>
		</form>
	);
}

export function CloseConsole() {
	const router = useRouter();
	return (
		<Button
			variant="outline"
			size="sm"
			onClick={async () => {
				await adminApi("/check", { method: "DELETE" }).catch(() => undefined);
				router.refresh();
			}}
		>
			Close console
		</Button>
	);
}

export function SuspendControls({
	organizationId,
	suspended,
}: {
	organizationId: string;
	suspended: boolean;
}) {
	const router = useRouter();
	const reasonId = useId();
	const [open, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	if (suspended) {
		return (
			<>
				<Button variant="outline" onClick={() => setOpen(true)}>
					Restore organisation
				</Button>
				<ConfirmDialog
					open={open}
					onOpenChange={setOpen}
					title="Restore this organisation?"
					description="Members can use AttendAI again straight away, and devices sync any check-ins they held."
					confirmLabel="Restore"
					onConfirm={async () => {
						await adminApi(`/organisations/${organizationId}/restore`);
						toast.success("Organisation restored");
						router.refresh();
					}}
				/>
			</>
		);
	}
	return (
		<>
			<Button variant="destructive-outline" onClick={() => setOpen(true)}>
				Suspend organisation
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="Suspend this organisation?"
				description="Members are locked out of the app and devices stop syncing. Nothing is deleted, and check-ins taken on devices are held until you restore it."
				confirmLabel="Suspend"
				destructive
				onConfirm={async () => {
					if (reason.trim().length < 3) throw new Error("Give a short reason.");
					await adminApi(`/organisations/${organizationId}/suspend`, { json: { reason: reason.trim() } });
					toast.success("Organisation suspended");
					setReason("");
					router.refresh();
				}}
			>
				<div className="space-y-1.5">
					<Label htmlFor={reasonId}>Reason (kept in the activity log)</Label>
					<Textarea id={reasonId} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
				</div>
			</ConfirmDialog>
		</>
	);
}

export function MemberActions({
	organizationId,
	userId,
	name,
}: {
	organizationId: string;
	userId: string;
	name: string;
}) {
	const [confirm, setConfirm] = useState<"sign-out" | "password-reset" | null>(null);
	return (
		<div className="flex justify-end gap-1">
			<Button size="sm" variant="ghost" onClick={() => setConfirm("sign-out")}>
				Sign out everywhere
			</Button>
			<Button size="sm" variant="ghost" onClick={() => setConfirm("password-reset")}>
				Send password reset
			</Button>
			<ConfirmDialog
				open={confirm !== null}
				onOpenChange={(open) => !open && setConfirm(null)}
				title={confirm === "sign-out" ? `Sign ${name} out everywhere?` : `Email ${name} a password reset?`}
				description={
					confirm === "sign-out"
						? "They'll need to sign in again on every browser. Their account and data are unchanged."
						: 'They get the same reset link as "Forgot password". Their current password keeps working until they change it.'
				}
				confirmLabel={confirm === "sign-out" ? "Sign out everywhere" : "Send reset link"}
				onConfirm={async () => {
					if (confirm === "sign-out") {
						const { sessions } = await adminApi<{ sessions: number }>(
							`/organisations/${organizationId}/members/${userId}/sign-out`,
						);
						toast.success(`${name} signed out of ${sessions} ${sessions === 1 ? "session" : "sessions"}`);
					} else {
						await adminApi(`/organisations/${organizationId}/members/${userId}/password-reset`);
						toast.success("Reset link sent");
					}
				}}
			/>
		</div>
	);
}

export function DeviceRevokeButton({ deviceId, name }: { deviceId: string; name: string }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button size="sm" variant="destructive-outline" onClick={() => setOpen(true)}>
				Revoke
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Revoke ${name}?`}
				description="The device stops taking check-ins and deletes its face data and student list. Check-ins it hadn't sent are held safely until the organisation recovers them. The organisation's administrators are told."
				confirmLabel="Revoke device"
				destructive
				typeToConfirm={name}
				onConfirm={async () => {
					await adminApi(`/devices/${deviceId}/revoke`);
					toast.success("Device revoked");
					router.refresh();
				}}
			/>
		</>
	);
}
