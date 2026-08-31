import Link from "next/link";

import { getSession } from "@/server/context";

import { AcceptInvitation } from "./accept-invitation";

export const metadata = { title: "Invitation" };

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const session = await getSession();

	if (!session) {
		return (
			<div className="space-y-6">
				<div className="space-y-1.5">
					<h1 className="text-2xl font-semibold tracking-[-0.025em]">You have been invited</h1>
					<p className="text-muted-foreground text-sm">
						Sign in or create an account with the email address the invitation was sent to, then accept it.
					</p>
				</div>
				<div className="flex flex-col gap-2 sm:flex-row">
					<Link
						href={`/sign-in?next=${encodeURIComponent(`/invitations/${id}`)}`}
						className="bg-primary text-primary-foreground hover:bg-primary-hover inline-flex h-11 flex-1 items-center justify-center rounded-md px-5 text-sm font-medium"
					>
						Sign in
					</Link>
					<Link
						href={`/sign-up?invitation=${encodeURIComponent(id)}`}
						className="border-border-strong bg-surface hover:bg-muted inline-flex h-11 flex-1 items-center justify-center rounded-md border px-5 text-sm font-medium"
					>
						Create an account
					</Link>
				</div>
			</div>
		);
	}

	return <AcceptInvitation invitationId={id} email={session.user.email} />;
}
