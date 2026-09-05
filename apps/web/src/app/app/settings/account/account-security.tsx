"use client";

import { Badge } from "@attendai/ui/components/badge";
import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { Skeleton } from "@attendai/ui/components/skeleton";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useOrg } from "@/components/app/org-context";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { authClient } from "@/lib/auth-client";
import { formatDateTime, relativeTime } from "@/lib/format";

import { Panel } from "../_components/settings-ui";

const passwordSchema = z
	.object({
		currentPassword: z.string().min(1, "Enter your current password."),
		newPassword: z.string().min(10, "Use at least 10 characters.").max(128, "Use 128 characters or fewer."),
		confirm: z.string(),
	})
	.refine((v) => v.newPassword === v.confirm, { message: "The passwords don't match.", path: ["confirm"] })
	.refine((v) => v.newPassword !== v.currentPassword, {
		message: "Choose a password you haven't used here before.",
		path: ["newPassword"],
	});

export function ChangePasswordForm() {
	const queryClient = useQueryClient();
	const [revokeOthers, setRevokeOthers] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof passwordSchema>>({
		resolver: zodResolver(passwordSchema),
		defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
	});
	const { errors, isSubmitting, isDirty } = form.formState;

	return (
		<form
			noValidate
			id="change-password"
			onSubmit={form.handleSubmit(async (values) => {
				setError(null);
				const result = await authClient.changePassword({
					currentPassword: values.currentPassword,
					newPassword: values.newPassword,
					revokeOtherSessions: revokeOthers,
				});
				if (result.error) {
					const message = result.error.message ?? "";
					setError(
						/invalid password/i.test(message)
							? "Your current password is not right. Check it and try again."
							: message || "Your password could not be changed. Try again.",
					);
					return;
				}
				form.reset();
				toast.success(
					revokeOthers ? "Password changed. Other browsers were signed out." : "Password changed",
				);
				await queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
			})}
		>
			<Panel
				title="Change password"
				footer={
					<Button type="submit" form="change-password" disabled={!isDirty || isSubmitting}>
						{isSubmitting ? <Spinner /> : null}
						Change password
					</Button>
				}
			>
				<div className="grid max-w-md gap-4">
					<TextField
						label="Current password"
						type="password"
						autoComplete="current-password"
						error={errors.currentPassword?.message}
						{...form.register("currentPassword")}
					/>
					<TextField
						label="New password"
						type="password"
						autoComplete="new-password"
						hint="At least 10 characters."
						error={errors.newPassword?.message}
						{...form.register("newPassword")}
					/>
					<TextField
						label="Repeat new password"
						type="password"
						autoComplete="new-password"
						error={errors.confirm?.message}
						{...form.register("confirm")}
					/>
					<Label className="flex cursor-pointer items-start gap-2.5 text-sm font-normal">
						<Checkbox
							checked={revokeOthers}
							onCheckedChange={(next) => setRevokeOthers(next)}
							className="mt-0.5"
						/>
						<span>
							Sign out of every other browser
							<span className="text-muted-foreground block text-xs">
								Recommended if you think someone else knows your password.
							</span>
						</span>
					</Label>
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

type AuthSession = {
	id: string;
	token: string;
	userAgent?: string | null;
	ipAddress?: string | null;
	createdAt: Date | string;
	updatedAt: Date | string;
};

function describeAgent(agent: string | null | undefined): { label: string; mobile: boolean } {
	if (!agent) return { label: "Unknown browser", mobile: false };
	const browser = /Edg\//.test(agent)
		? "Edge"
		: /OPR\//.test(agent)
			? "Opera"
			: /Firefox\//.test(agent)
				? "Firefox"
				: /Chrome\//.test(agent)
					? "Chrome"
					: /Safari\//.test(agent)
						? "Safari"
						: "Browser";
	const os = /Windows/.test(agent)
		? "Windows"
		: /iPhone|iPad/.test(agent)
			? "iOS"
			: /Android/.test(agent)
				? "Android"
				: /Mac OS X/.test(agent)
					? "macOS"
					: /CrOS/.test(agent)
						? "ChromeOS"
						: /Linux/.test(agent)
							? "Linux"
							: null;
	return {
		label: os ? `${browser} on ${os}` : browser,
		mobile: /Mobile|iPhone|Android/.test(agent),
	};
}

export function SessionsPanel({ currentSessionId }: { currentSessionId: string }) {
	const { timezone } = useOrg();
	const queryClient = useQueryClient();
	const [confirmAll, setConfirmAll] = useState(false);
	const [revoking, setRevoking] = useState<string | null>(null);
	const sessions = useQuery({
		queryKey: ["auth-sessions"],
		queryFn: async () => {
			const result = await authClient.listSessions();
			if (result.error) throw new Error(result.error.message ?? "Could not load your sessions.");
			return (result.data ?? []) as AuthSession[];
		},
	});
	const list = [...(sessions.data ?? [])].sort((a, b) => {
		if (a.id === currentSessionId) return -1;
		if (b.id === currentSessionId) return 1;
		return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
	});
	const others = list.filter((s) => s.id !== currentSessionId);

	return (
		<Panel
			title="Where you're signed in"
			description="Sign out of any browser you don't recognise or no longer use."
			footer={
				others.length > 0 ? (
					<Button variant="outline" onClick={() => setConfirmAll(true)}>
						Sign out everywhere else
					</Button>
				) : undefined
			}
		>
			{sessions.isPending ? (
				<div role="status" className="space-y-3" aria-busy="true" aria-label="Loading sessions">
					<Skeleton className="h-10 w-full" />
					<Skeleton className="h-10 w-full" />
				</div>
			) : sessions.isError ? (
				<div className="flex flex-wrap items-center gap-3">
					<FormAlert>Your sessions could not be loaded. Check your connection.</FormAlert>
					<Button variant="outline" size="sm" onClick={() => void sessions.refetch()}>
						Try again
					</Button>
				</div>
			) : (
				<ul className="-my-2 divide-y">
					{list.map((s) => {
						const agent = describeAgent(s.userAgent);
						const current = s.id === currentSessionId;
						const Icon = agent.mobile ? Smartphone : Monitor;
						return (
							<li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
								<Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
								<div className="min-w-0 flex-1">
									<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
										{agent.label}
										{current ? <Badge variant="secondary">This browser</Badge> : null}
									</p>
									<p className="text-muted-foreground tabular text-xs">
										{s.ipAddress ? `${s.ipAddress} · ` : ""}
										Signed in {formatDateTime(s.createdAt, timezone)}
										{!current ? ` · active ${relativeTime(s.updatedAt)}` : ""}
									</p>
								</div>
								{!current ? (
									<Button
										variant="ghost"
										size="sm"
										disabled={revoking === s.id}
										onClick={async () => {
											setRevoking(s.id);
											const result = await authClient.revokeSession({ token: s.token });
											setRevoking(null);
											if (result.error) {
												toast.error("That session could not be signed out. Try again.");
												return;
											}
											toast.success(`Signed out of ${agent.label}`);
											await queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
										}}
									>
										{revoking === s.id ? <Spinner /> : null}
										Sign out
									</Button>
								) : null}
							</li>
						);
					})}
				</ul>
			)}
			<ConfirmDialog
				open={confirmAll}
				onOpenChange={setConfirmAll}
				title="Sign out everywhere else?"
				description={`You stay signed in here. The other ${others.length === 1 ? "browser" : `${others.length} browsers`} will need your password again.`}
				confirmLabel="Sign out everywhere else"
				onConfirm={async () => {
					const result = await authClient.revokeOtherSessions();
					if (result.error) throw new Error("The other sessions could not be signed out. Try again.");
					toast.success("Signed out of every other browser");
					await queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
				}}
			/>
		</Panel>
	);
}
