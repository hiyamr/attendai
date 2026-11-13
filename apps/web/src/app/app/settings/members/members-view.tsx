"use client";

import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@attendai/shared/permissions";
import { Badge } from "@attendai/ui/components/badge";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Copy, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useOrg } from "@/components/app/org-context";
import { EmptyNote } from "@/components/app/page-header";
import { FormAlert } from "@/components/auth/form-bits";
import { formatDate, relativeTime } from "@/lib/format";
import type { listInvitations, listMembers } from "@/server/services/organisation";

import { type EmailDeliveryMode, EmailDeliveryNote, Panel } from "../_components/settings-ui";
import {
	cancelInvitationAction,
	inviteMemberAction,
	removeMemberAction,
	updateMemberRoleAction,
} from "./actions";

type Member = Awaited<ReturnType<typeof listMembers>>[number];
type Invitation = Awaited<ReturnType<typeof listInvitations>>[number];

const roleLabel = (role: string) => ROLE_LABELS[role as Role] ?? role;

function copy(text: string, what: string) {
	void navigator.clipboard.writeText(text).then(
		() => toast.success(`${what} copied`),
		() => toast.error("Could not copy. Select the link and copy it by hand."),
	);
}

export function MembersView({
	members,
	invitations,
	groupNames,
	canManage,
	currentMemberId,
	viewerRole,
	delivery,
	baseUrl,
}: {
	members: Member[];
	invitations: Invitation[];
	groupNames: Record<string, string>;
	canManage: boolean;
	currentMemberId: string;
	viewerRole: Role;
	delivery: EmailDeliveryMode;
	baseUrl: string;
}) {
	const router = useRouter();
	const { timezone } = useOrg();
	const [removing, setRemoving] = useState<Member | null>(null);
	const [selfRole, setSelfRole] = useState<Role | null>(null);
	const [cancelling, setCancelling] = useState<Invitation | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);
	const ownerCount = members.filter((m) => m.role === "owner").length;
	const assignable: Role[] = viewerRole === "owner" ? ["owner", "admin", "tutor"] : ["admin", "tutor"];
	const inviteLink = (id: string) => `${baseUrl}/invitations/${id}`;

	async function changeRole(target: Member, role: Role) {
		setBusyId(target.memberId);
		const result = await updateMemberRoleAction({ memberId: target.memberId, role });
		setBusyId(null);
		if (!result.ok) {
			toast.error(result.error);
			return;
		}
		toast.success(`${target.name} is now ${roleLabel(role).toLowerCase()}`);
		router.refresh();
	}

	function lockReason(m: Member): string | null {
		if (!canManage) return "read-only";
		if (m.role === "owner" && ownerCount <= 1) return "The organisation needs at least one owner.";
		if (m.role === "owner" && viewerRole !== "owner") return "Only an owner can change an owner.";
		return null;
	}

	return (
		<div className="space-y-5">
			{canManage ? <InvitePanel delivery={delivery} inviteLink={inviteLink} viewerRole={viewerRole} /> : null}

			<Panel title="People" description={`${members.length} ${members.length === 1 ? "member" : "members"}`}>
				<ul className="-my-2 divide-y">
					{members.map((m) => {
						const isSelf = m.memberId === currentMemberId;
						const locked = lockReason(m);
						const groups = m.groupIds.map((id) => groupNames[id]).filter(Boolean);
						const hiddenGroups = m.groupIds.length - groups.length;
						return (
							<li key={m.memberId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
								<div className="min-w-0 flex-1 basis-56">
									<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
										<span className="truncate">{m.name}</span>
										{isSelf ? <Badge variant="secondary">You</Badge> : null}
									</p>
									<p className="text-muted-foreground truncate text-xs">
										{m.email}
										{m.staffId ? (
											<>
												<span aria-hidden> · </span>
												Staff ID <span className="text-foreground tabular font-mono">{m.staffId}</span>
											</>
										) : null}
									</p>
									{m.role === "tutor" || groups.length > 0 ? (
										<p className="text-muted-foreground mt-1 text-xs">
											{groups.length || hiddenGroups
												? `Tutors ${[...groups, ...(hiddenGroups ? [`${hiddenGroups} other`] : [])].join(", ")}`
												: "Not assigned to any groups yet"}
										</p>
									) : null}
								</div>
								<div className="flex items-center gap-2">
									{canManage && !locked ? (
										<>
											<Label htmlFor={`role-${m.memberId}`} className="sr-only">
												Role for {m.name}
											</Label>
											<NativeSelect
												id={`role-${m.memberId}`}
												value={m.role}
												disabled={busyId === m.memberId}
												onChange={(e) => {
													const role = e.target.value as Role;
													if (isSelf) setSelfRole(role);
													else void changeRole(m, role);
												}}
												className="w-40"
											>
												{(assignable.includes(m.role as Role)
													? assignable
													: [m.role as Role, ...assignable]
												).map((role) => (
													<NativeSelectOption key={role} value={role}>
														{roleLabel(role)}
													</NativeSelectOption>
												))}
											</NativeSelect>
										</>
									) : (
										<span
											className="inline-flex h-9 items-center px-1 text-sm"
											title={locked && locked !== "read-only" ? locked : undefined}
										>
											{roleLabel(m.role)}
										</span>
									)}
									{canManage && !isSelf && !locked ? (
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={`Remove ${m.name}`}
											onClick={() => setRemoving(m)}
										>
											<Trash2 />
										</Button>
									) : canManage ? (
										<span className="inline-block size-8" aria-hidden />
									) : null}
								</div>
							</li>
						);
					})}
				</ul>
				{canManage ? (
					<dl className="mt-4 grid gap-2 border-t pt-4 text-xs sm:grid-cols-3">
						{(["owner", "admin", "tutor"] as const).map((role) => (
							<div key={role}>
								<dt className="font-medium">{ROLE_LABELS[role]}</dt>
								<dd className="text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</dd>
							</div>
						))}
					</dl>
				) : null}
			</Panel>

			{canManage ? (
				<Panel
					title="Pending invitations"
					description="Invitations last 7 days. Inviting the same address again replaces the old one."
				>
					{invitations.length === 0 ? (
						<EmptyNote title="No pending invitations">
							People you invite appear here until they accept.
						</EmptyNote>
					) : (
						<ul className="-my-2 divide-y">
							{invitations.map((inv) => {
								const expired = new Date(inv.expiresAt).getTime() < Date.now();
								return (
									<li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
										<div className="min-w-0 flex-1 basis-56">
											<p className="truncate text-sm font-medium">{inv.email}</p>
											<p className="text-muted-foreground text-xs">
												{roleLabel(inv.role ?? "tutor")} ·{" "}
												{expired ? (
													<span className="text-destructive">
														Expired {formatDate(inv.expiresAt, timezone)}
													</span>
												) : (
													<span title={formatDate(inv.expiresAt, timezone)}>
														Expires {relativeTime(inv.expiresAt)}
													</span>
												)}
											</p>
										</div>
										<div className="flex gap-1">
											{!expired ? (
												<Button
													variant="ghost"
													size="sm"
													onClick={() => copy(inviteLink(inv.id), "Invitation link")}
												>
													<Copy />
													Copy link
												</Button>
											) : null}
											<Button variant="ghost" size="sm" onClick={() => setCancelling(inv)}>
												Cancel
											</Button>
										</div>
									</li>
								);
							})}
						</ul>
					)}
				</Panel>
			) : null}

			<ConfirmDialog
				open={removing !== null}
				onOpenChange={(open) => {
					if (!open) setRemoving(null);
				}}
				title={removing ? `Remove ${removing.name}?` : "Remove member?"}
				description="They lose access to this organisation straight away and are taken off any groups they tutor. Attendance they recorded stays. You can invite them again later."
				confirmLabel="Remove member"
				destructive
				onConfirm={async () => {
					if (!removing) return;
					const result = await removeMemberAction(removing.memberId);
					if (!result.ok) throw new Error(result.error);
					toast.success(`${removing.name} was removed`);
					router.refresh();
				}}
			/>
			<ConfirmDialog
				open={selfRole !== null}
				onOpenChange={(open) => {
					if (!open) setSelfRole(null);
				}}
				title={`Change your own role to ${selfRole ? roleLabel(selfRole).toLowerCase() : ""}?`}
				description={
					selfRole === "tutor"
						? "You'll lose access to members, devices and organisation settings. Someone else will have to give it back."
						: "Your access changes as soon as you confirm."
				}
				confirmLabel="Change my role"
				onConfirm={async () => {
					const me = members.find((m) => m.memberId === currentMemberId);
					if (!me || !selfRole) return;
					const result = await updateMemberRoleAction({ memberId: me.memberId, role: selfRole });
					if (!result.ok) throw new Error(result.error);
					toast.success("Your role was changed");
					router.refresh();
				}}
			/>
			<ConfirmDialog
				open={cancelling !== null}
				onOpenChange={(open) => {
					if (!open) setCancelling(null);
				}}
				title="Cancel this invitation?"
				description={`The link sent to ${cancelling?.email ?? "this address"} will stop working.`}
				confirmLabel="Cancel invitation"
				destructive
				onConfirm={async () => {
					if (!cancelling) return;
					const result = await cancelInvitationAction(cancelling.id);
					if (!result.ok) throw new Error(result.error);
					toast.success("Invitation cancelled");
					router.refresh();
				}}
			/>
		</div>
	);
}

function InvitePanel({
	delivery,
	inviteLink,
	viewerRole,
}: {
	delivery: EmailDeliveryMode;
	inviteLink: (id: string) => string;
	viewerRole: Role;
}) {
	const router = useRouter();
	const id = useId();
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<"tutor" | "admin">("tutor");
	const [error, setError] = useState<string | null>(null);
	const [created, setCreated] = useState<{ email: string; link: string } | null>(null);
	const [pending, startTransition] = useTransition();

	return (
		<Panel
			title="Invite someone"
			description="They get an invitation to create an account or sign in, then join this organisation."
		>
			<div className="space-y-4">
				<EmailDeliveryNote delivery={delivery} subject="invitations" />
				<form
					className="flex flex-col gap-3 sm:flex-row sm:items-end"
					onSubmit={(e) => {
						e.preventDefault();
						setError(null);
						setCreated(null);
						const address = email.trim();
						if (!address) {
							setError("Enter an email address.");
							return;
						}
						startTransition(async () => {
							const result = await inviteMemberAction({ email: address, role });
							if (!result.ok) {
								setError(result.error);
								return;
							}
							setEmail("");
							setCreated({ email: address, link: inviteLink(result.data.id) });
							toast.success(
								delivery === "unavailable" ? "Invitation created" : `Invitation sent to ${address}`,
							);
							router.refresh();
						});
					}}
				>
					<div className="min-w-0 flex-1 space-y-1.5">
						<Label htmlFor={`${id}-email`}>Email</Label>
						<Input
							id={`${id}-email`}
							type="email"
							autoComplete="off"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							placeholder="name@example.com"
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={`${id}-role`}>Role</Label>
						<NativeSelect
							id={`${id}-role`}
							value={role}
							onChange={(e) => setRole(e.target.value as "tutor" | "admin")}
							className="w-full sm:w-40"
						>
							<NativeSelectOption value="tutor">{ROLE_LABELS.tutor}</NativeSelectOption>
							<NativeSelectOption value="admin">{ROLE_LABELS.admin}</NativeSelectOption>
						</NativeSelect>
					</div>
					<Button type="submit" disabled={pending}>
						{pending ? <Spinner /> : null}
						{delivery === "unavailable" ? "Create invitation" : "Send invitation"}
					</Button>
				</form>
				{viewerRole === "owner" ? (
					<p className="text-muted-foreground text-xs">
						To add another owner, invite them as an administrator and change their role once they have joined.
					</p>
				) : null}
				{error ? <FormAlert>{error}</FormAlert> : null}
				{created && delivery !== "smtp" ? (
					<div className="space-y-2 rounded-md border border-dashed p-3">
						<p className="text-sm">
							{delivery === "unavailable"
								? `Email is not set up, so send this link to ${created.email} yourself.`
								: `Invitation for ${created.email}. You can also share the link directly.`}
						</p>
						<div className="flex gap-2">
							<Input
								readOnly
								value={created.link}
								aria-label="Invitation link"
								onFocus={(e) => e.target.select()}
							/>
							<Button variant="outline" onClick={() => copy(created.link, "Invitation link")}>
								<Copy />
								Copy
							</Button>
						</div>
					</div>
				) : null}
			</div>
		</Panel>
	);
}
