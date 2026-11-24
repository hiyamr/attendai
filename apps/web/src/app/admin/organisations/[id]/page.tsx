import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatDate, formatDateTime } from "@/lib/format";
import { requirePlatformAdminPage } from "@/server/platform";
import { getOrganisationDetail } from "@/server/services/platform-admin";

import { DeviceRevokeButton, MemberActions, SuspendControls } from "../../admin-actions";

export const metadata: Metadata = { title: "Organisation" };

const TZ = "Europe/London";

const ACTION_LABELS: Record<string, string> = {
	"organisation.suspended": "Suspended the organisation",
	"organisation.restored": "Restored the organisation",
	"user.signed_out_everywhere": "Signed a member out everywhere",
	"user.password_reset_sent": "Sent a password reset",
	"device.revoked": "Revoked a device",
};

export default async function AdminOrganisationPage({ params }: { params: Promise<{ id: string }> }) {
	const actor = await requirePlatformAdminPage();
	if (!actor) return null;
	const { id } = await params;
	const org = await getOrganisationDetail(actor, id).catch(() => null);
	if (!org) notFound();

	return (
		<div className="space-y-6">
			<div>
				<Link href="/admin" className="text-muted-foreground hover:text-foreground text-sm">
					Organisations
				</Link>
				<div className="mt-1 flex flex-wrap items-start justify-between gap-3">
					<div>
						<h1 className="text-2xl font-semibold tracking-[-0.02em]">{org.name}</h1>
						<p className="text-muted-foreground text-sm">
							{org.slug} · created {formatDate(org.createdAt, TZ)}
						</p>
					</div>
					<SuspendControls organizationId={org.id} suspended={Boolean(org.suspendedAt)} />
				</div>
				{org.suspendedAt ? (
					<p className="border-absent/30 bg-absent-soft text-absent mt-3 rounded-md border px-3 py-2 text-sm">
						Suspended on {formatDateTime(org.suspendedAt, TZ)}. Reason: {org.suspendedReason}
					</p>
				) : null}
			</div>

			<section className="space-y-2">
				<h2 className="font-semibold">Members</h2>
				<div className="bg-surface overflow-x-auto rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Name</TableHead>
								<TableHead>Role</TableHead>
								<TableHead>Last sign-in</TableHead>
								<TableHead className="text-right">Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{org.members.map((m) => (
								<TableRow key={m.memberId}>
									<TableCell>
										<span className="font-medium">{m.name}</span>
										<span className="text-muted-foreground block text-xs">{m.email}</span>
									</TableCell>
									<TableCell className="capitalize">{m.role}</TableCell>
									<TableCell className="text-sm">
										{m.lastSignIn ? formatDateTime(m.lastSignIn, TZ) : "Never"}
									</TableCell>
									<TableCell className="text-right">
										<MemberActions organizationId={org.id} userId={m.userId} name={m.name} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			</section>

			<section className="space-y-2">
				<h2 className="font-semibold">Devices</h2>
				<div className="bg-surface overflow-x-auto rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Device</TableHead>
								<TableHead>Status</TableHead>
								<TableHead>Last seen</TableHead>
								<TableHead className="text-right">Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{org.devices.length === 0 ? (
								<TableRow>
									<TableCell colSpan={4} className="text-muted-foreground py-4 text-center">
										No devices.
									</TableCell>
								</TableRow>
							) : null}
							{org.devices.map((d) => (
								<TableRow key={d.id}>
									<TableCell>
										<span className="font-medium">{d.name}</span>
										<span className="text-muted-foreground block text-xs">{d.softwareVersion ?? ""}</span>
									</TableCell>
									<TableCell className="capitalize">{d.status}</TableCell>
									<TableCell className="text-sm">
										{d.lastSeenAt ? formatDateTime(d.lastSeenAt, TZ) : "Never"}
									</TableCell>
									<TableCell className="text-right">
										{d.status === "active" ? <DeviceRevokeButton deviceId={d.id} name={d.name} /> : null}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			</section>

			<section className="space-y-2">
				<h2 className="font-semibold">Support activity</h2>
				{org.history.length === 0 ? (
					<p className="text-muted-foreground text-sm">No support actions yet.</p>
				) : (
					<ul className="bg-surface divide-y rounded-lg border text-sm">
						{org.history.map((h) => (
							<li key={h.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
								<span>
									{ACTION_LABELS[h.action] ?? h.action}{" "}
									<span className="text-muted-foreground">by {h.actorName}</span>
								</span>
								<span className="text-muted-foreground tabular text-xs">
									{formatDateTime(h.createdAt, TZ)}
								</span>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
