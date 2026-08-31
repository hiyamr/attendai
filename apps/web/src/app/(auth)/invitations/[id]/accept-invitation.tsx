"use client";

import { isRole, ROLE_DESCRIPTIONS, ROLE_LABELS } from "@attendai/shared/permissions";
import { Button } from "@attendai/ui/components/button";
import { Skeleton } from "@attendai/ui/components/skeleton";
import { Spinner } from "@attendai/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormAlert } from "@/components/auth/form-bits";
import { authClient } from "@/lib/auth-client";

export function AcceptInvitation({ invitationId, email }: { invitationId: string; email: string }) {
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState<"accept" | "reject" | null>(null);
	const invitation = useQuery({
		queryKey: ["invitation", invitationId],
		queryFn: async () => {
			const result = await authClient.organization.getInvitation({ query: { id: invitationId } });
			if (result.error) throw new Error(result.error.message ?? "Invitation not found");
			return result.data;
		},
		retry: false,
	});

	if (invitation.isPending) {
		return (
			<div className="space-y-4">
				<Skeleton className="h-8 w-2/3" />
				<Skeleton className="h-4 w-full" />
				<Skeleton className="h-11 w-full" />
			</div>
		);
	}

	if (invitation.isError || !invitation.data) {
		return (
			<div className="space-y-5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Invitation unavailable</h1>
				<FormAlert>
					This invitation has expired, was cancelled, or was sent to a different email address than {email}.
					Ask the person who invited you to send a new one.
				</FormAlert>
				<Button variant="outline" onClick={() => router.push("/app")}>
					Go to your workspace
				</Button>
			</div>
		);
	}

	const data = invitation.data;
	const role = data.role && isRole(data.role) ? data.role : "tutor";

	return (
		<div className="space-y-7">
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-[-0.025em]">Join {data.organizationName}</h1>
				<p className="text-muted-foreground text-sm">
					{data.inviterEmail} invited {email} to join as {ROLE_LABELS[role].toLowerCase()}.
				</p>
			</div>
			<div className="bg-surface rounded-md border p-4 text-sm">
				<p className="font-medium">{ROLE_LABELS[role]}</p>
				<p className="text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
			</div>
			{error ? <FormAlert>{error}</FormAlert> : null}
			<div className="flex flex-col gap-2 sm:flex-row">
				<Button
					size="lg"
					className="flex-1"
					disabled={pending !== null}
					onClick={async () => {
						setPending("accept");
						setError(null);
						const result = await authClient.organization.acceptInvitation({ invitationId });
						if (result.error) {
							setError(result.error.message ?? "The invitation could not be accepted.");
							setPending(null);
							return;
						}
						await authClient.organization.setActive({ organizationId: data.organizationId });
						router.push("/app");
						router.refresh();
					}}
				>
					{pending === "accept" ? <Spinner /> : null}
					Accept invitation
				</Button>
				<Button
					size="lg"
					variant="outline"
					className="flex-1"
					disabled={pending !== null}
					onClick={async () => {
						setPending("reject");
						await authClient.organization.rejectInvitation({ invitationId });
						router.push("/app");
					}}
				>
					Decline
				</Button>
			</div>
		</div>
	);
}
