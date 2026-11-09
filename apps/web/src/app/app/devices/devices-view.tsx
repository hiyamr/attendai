"use client";

import { Badge } from "@attendai/ui/components/badge";
import { Button } from "@attendai/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@attendai/ui/components/dropdown-menu";
import { cn } from "@attendai/ui/lib/utils";
import { AlertTriangle, Laptop, MonitorSmartphone, MoreHorizontal, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { AutoRefresh } from "@/components/app/auto-refresh";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { GroupTag } from "@/components/app/group";
import { EmptyNote, PageHeader, Section } from "@/components/app/page-header";
import { api } from "@/lib/api";
import { formatDateTime, plural, relativeTime } from "@/lib/format";

import { EditDeviceDialog } from "./edit-device-dialog";
import { PairDeviceDialog } from "./pair-device-dialog";
import { RecoverDialog } from "./recover-dialog";
import type { DeviceRow, GroupOption } from "./shared";

const CAMERA_LABELS: Record<string, string> = {
	ready: "Ready",
	in_use: "In use by another app",
	unavailable: "Not found",
	not_configured: "Not set up",
};

type DialogState =
	| { kind: "edit"; device: DeviceRow }
	| { kind: "revoke"; device: DeviceRow }
	| { kind: "recover"; device: DeviceRow }
	| { kind: "share"; device: DeviceRow }
	| { kind: "unshare"; device: DeviceRow }
	| null;

export function DevicesView({
	devices,
	groups,
	canManage,
	defaultOfflineHours,
	timezone,
	sharingEnabled,
}: {
	devices: DeviceRow[];
	groups: GroupOption[];
	canManage: boolean;
	defaultOfflineHours: number;
	timezone: string;
	sharingEnabled: boolean;
}) {
	const router = useRouter();
	const [pairOpen, setPairOpen] = useState(false);
	const [dialog, setDialog] = useState<DialogState>(null);
	const active = devices.filter((d) => d.status === "active");
	const revoked = devices.filter((d) => d.status === "revoked");
	const colours = new Map(groups.map((g) => [g.id, g.colour]));

	const pairButton = canManage ? (
		<Button onClick={() => setPairOpen(true)}>
			<Plus />
			Pair a device
		</Button>
	) : null;

	return (
		<div className="space-y-6">
			<AutoRefresh intervalMs={30_000} enabled={!pairOpen && dialog === null} />
			<PageHeader
				title="Devices"
				description="Laptops and tablets that run the check-in kiosk for your organisation."
				actions={pairButton}
			/>

			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed px-4 py-3 text-sm">
				<Laptop className="text-muted-foreground size-4 shrink-0" aria-hidden />
				<span className="font-medium">Is this laptop paired?</span>
				<span className="text-muted-foreground">
					Open the kiosk on it. A paired laptop goes straight to check-in, an unpaired one asks for a pairing
					code.
				</span>
				<Link
					href="/kiosk"
					className="text-primary focus-visible:ring-ring rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
				>
					Open the kiosk
				</Link>
			</div>

			{devices.length === 0 ? (
				<Section title="Your devices">
					<EmptyNote
						icon={MonitorSmartphone}
						title="No devices yet"
						action={
							canManage ? (
								pairButton
							) : (
								<p className="text-muted-foreground text-xs">Ask an administrator to pair one.</p>
							)
						}
					>
						A device is a laptop or tablet by the door where people check in. It keeps check-ins on the device
						and sends them to your workspace whenever it has a connection.
					</EmptyNote>
				</Section>
			) : (
				<>
					<Section
						title="Active"
						description={active.length ? plural(active.length, "device") : "No active devices"}
					>
						{active.length ? (
							<ul className="divide-y">
								{active.map((d) => (
									<DeviceItem
										key={d.id}
										device={d}
										colours={colours}
										canManage={canManage}
										timezone={timezone}
										defaultOfflineHours={defaultOfflineHours}
										sharingEnabled={sharingEnabled}
										onAction={(kind) => setDialog({ kind, device: d })}
									/>
								))}
							</ul>
						) : (
							<EmptyNote title="Every device has been revoked" action={pairButton}>
								Pair a device to take check-ins again.
							</EmptyNote>
						)}
					</Section>
					{revoked.length ? (
						<Section
							title="Revoked"
							description="These devices no longer take check-ins. Any they had not sent are held on the device."
						>
							<ul className="divide-y">
								{revoked.map((d) => (
									<DeviceItem
										key={d.id}
										device={d}
										colours={colours}
										canManage={canManage}
										timezone={timezone}
										defaultOfflineHours={defaultOfflineHours}
										sharingEnabled={sharingEnabled}
										onAction={(kind) => setDialog({ kind, device: d })}
									/>
								))}
							</ul>
						</Section>
					) : null}
				</>
			)}

			{canManage ? (
				<>
					<PairDeviceDialog
						open={pairOpen}
						onOpenChange={(next) => {
							setPairOpen(next);
							if (!next) router.refresh();
						}}
						groups={groups}
						devices={devices}
					/>
					<EditDeviceDialog
						device={dialog?.kind === "edit" ? dialog.device : null}
						groups={groups}
						defaultOfflineHours={defaultOfflineHours}
						onOpenChange={(next) => {
							if (!next) setDialog(null);
						}}
					/>
					<ConfirmDialog
						open={dialog?.kind === "revoke"}
						onOpenChange={(next) => {
							if (!next) setDialog(null);
						}}
						title={dialog?.kind === "revoke" ? `Revoke ${dialog.device.name}?` : "Revoke device?"}
						description={
							<span className="block space-y-2">
								<span className="block">The device stops taking check-ins straight away.</span>
								<span className="block">
									The next time it connects, face data and PIN data are wiped from it.
								</span>
								<span className="block">
									Check-ins it has not sent yet stay on the device in quarantine until you recover them. You
									cannot undo a revocation; to use the device again, pair it as a new one.
								</span>
							</span>
						}
						confirmLabel="Revoke device"
						destructive
						typeToConfirm={dialog?.kind === "revoke" ? dialog.device.name : undefined}
						onConfirm={async () => {
							if (dialog?.kind !== "revoke") return;
							await api(`/devices/${dialog.device.id}/revoke`, { method: "POST" });
							toast.success(`${dialog.device.name} was revoked`);
							router.refresh();
						}}
					/>
					<ConfirmDialog
						open={dialog?.kind === "share"}
						onOpenChange={(next) => {
							if (!next) setDialog(null);
						}}
						title={dialog?.kind === "share" ? `Approve ${dialog.device.name} for sharing?` : "Approve kiosk?"}
						description={
							<span className="block space-y-2">
								<span className="block">
									It will receive face templates for students who agreed to sharing and are expected at its
									sessions.
								</span>
								<span className="block">
									First check that this fingerprint matches the one on the kiosk, under Staff, then Device
									settings:
								</span>
								<span className="bg-muted block rounded-md px-3 py-2 text-center font-mono text-base tracking-wide">
									{dialog?.kind === "share" ? dialog.device.sharingFingerprint : null}
								</span>
								<span className="block">If they don&apos;t match, don&apos;t approve it.</span>
							</span>
						}
						confirmLabel="They match, approve"
						onConfirm={async () => {
							if (dialog?.kind !== "share") return;
							await api(`/devices/${dialog.device.id}/sharing`, { method: "PUT", json: { approved: true } });
							toast.success(`${dialog.device.name} can now receive shared templates`);
							router.refresh();
						}}
					/>
					<ConfirmDialog
						open={dialog?.kind === "unshare"}
						onOpenChange={(next) => {
							if (!next) setDialog(null);
						}}
						title={dialog?.kind === "unshare" ? `Stop sharing with ${dialog.device.name}?` : "Stop sharing?"}
						description="Its keys for shared templates are deleted now, and the kiosk deletes the templates it received from other kiosks at its next sync. Templates it enrolled itself stay on it."
						confirmLabel="Stop sharing"
						destructive
						onConfirm={async () => {
							if (dialog?.kind !== "unshare") return;
							await api(`/devices/${dialog.device.id}/sharing`, { method: "PUT", json: { approved: false } });
							toast.success(`${dialog.device.name} no longer receives shared templates`);
							router.refresh();
						}}
					/>
					<RecoverDialog
						device={dialog?.kind === "recover" ? dialog.device : null}
						onOpenChange={(next) => {
							if (!next) setDialog(null);
						}}
					/>
				</>
			) : null}
		</div>
	);
}

function DeviceItem({
	device: d,
	colours,
	canManage,
	timezone,
	defaultOfflineHours,
	sharingEnabled,
	onAction,
}: {
	device: DeviceRow;
	colours: Map<string, string>;
	canManage: boolean;
	timezone: string;
	defaultOfflineHours: number;
	sharingEnabled: boolean;
	onAction: (kind: "edit" | "revoke" | "recover" | "share" | "unshare") => void;
}) {
	const isRevoked = d.status === "revoked";
	const models = Object.values(d.models ?? {}).filter(Boolean);
	const cameraLabel = d.cameraStatus ? (CAMERA_LABELS[d.cameraStatus] ?? d.cameraStatus) : "Not reported";
	const cameraProblem = d.cameraStatus === "unavailable" || d.cameraStatus === "in_use";

	return (
		<li className="px-4 py-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 space-y-1.5">
					<div className="flex flex-wrap items-center gap-2">
						<h3 className="truncate font-medium">{d.name}</h3>
						{isRevoked ? (
							<Badge variant="destructive">Revoked</Badge>
						) : (
							<span
								className={cn(
									"inline-flex h-5 items-center gap-1.5 rounded-md border px-1.5 text-xs font-medium",
									d.online
										? "border-present/25 bg-present-soft text-present"
										: "border-pending/50 text-muted-foreground border-dashed",
								)}
							>
								<span
									aria-hidden
									className={cn("size-1.5 rounded-full", d.online ? "bg-present" : "bg-pending")}
								/>
								{d.online ? "Online" : "Offline"}
							</span>
						)}
						{!isRevoked && !d.clockTrusted ? (
							<span className="border-late/30 bg-late-soft text-late inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-xs font-medium">
								<AlertTriangle className="size-3" aria-hidden />
								Clock not trusted
							</span>
						) : null}
					</div>
					<div className="flex flex-wrap gap-1.5">
						{d.groups.length ? (
							d.groups.map((g) => <GroupTag key={g.id} name={g.name} colour={colours.get(g.id) ?? null} />)
						) : (
							<span className="text-muted-foreground text-xs">No groups assigned</span>
						)}
					</div>
				</div>
				{canManage ? (
					<div className="flex items-center gap-2">
						{isRevoked ? (
							<Button variant="outline" size="sm" onClick={() => onAction("recover")}>
								Recover check-ins
							</Button>
						) : null}
						{!isRevoked ? (
							<DropdownMenu>
								<DropdownMenuTrigger
									render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${d.name}`} />}
								>
									<MoreHorizontal />
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end">
									<DropdownMenuItem onClick={() => onAction("edit")}>Edit device</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuItem variant="destructive" onClick={() => onAction("revoke")}>
										Revoke device
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						) : null}
					</div>
				) : null}
			</div>

			{isRevoked && d.quarantinedCount > 0 ? (
				<p className="border-late/30 bg-late-soft mt-3 flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
					<AlertTriangle className="text-late mt-0.5 size-4 shrink-0" aria-hidden />
					<span>
						{plural(d.quarantinedCount, "check-in")} waiting on this device.{" "}
						{canManage
							? "Recover them to send them to the review queue."
							: "An administrator can recover them."}
					</span>
				</p>
			) : null}

			<dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-3 lg:grid-cols-6">
				<Detail label="Last seen">
					{d.lastSeenAt ? (
						<time
							dateTime={new Date(d.lastSeenAt).toISOString()}
							title={formatDateTime(d.lastSeenAt, timezone)}
						>
							{relativeTime(d.lastSeenAt)}
						</time>
					) : (
						"Never"
					)}
				</Detail>
				<Detail label="Last sync">
					{d.lastSyncAt ? (
						<time
							dateTime={new Date(d.lastSyncAt).toISOString()}
							title={formatDateTime(d.lastSyncAt, timezone)}
						>
							{relativeTime(d.lastSyncAt)}
						</time>
					) : (
						"Never"
					)}
				</Detail>
				<Detail label="Waiting to send">
					<span className={cn("tabular", d.pendingCount > 0 && "text-late font-medium")}>
						{d.pendingCount}
					</span>
					{d.quarantinedCount > 0 ? (
						<span className="text-late tabular block text-xs">{d.quarantinedCount} in quarantine</span>
					) : null}
				</Detail>
				<Detail label="Camera">
					<span className={cn(cameraProblem && "text-late")}>{cameraLabel}</span>
					{d.cameraName ? (
						<span className="text-muted-foreground block truncate text-xs" title={d.cameraName}>
							{d.cameraName}
						</span>
					) : null}
				</Detail>
				<Detail label="Software">
					<span className="tabular">{d.softwareVersion ?? "Unknown"}</span>
					{models.length ? (
						<span className="text-muted-foreground block truncate text-xs" title={models.join(", ")}>
							{models.join(", ")}
						</span>
					) : null}
				</Detail>
				<Detail label={isRevoked ? "Revoked" : "Offline allowance"}>
					{isRevoked && d.revokedAt ? (
						<span className="tabular">{formatDateTime(d.revokedAt, timezone)}</span>
					) : (
						<span className="tabular">
							{d.offlineGrantHours ?? defaultOfflineHours} hours
							{d.offlineGrantHours === null ? (
								<span className="text-muted-foreground block text-xs">Organisation default</span>
							) : null}
						</span>
					)}
				</Detail>
			</dl>

			{sharingEnabled && !isRevoked ? (
				<div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-3 py-2.5 text-sm">
					<div className="min-w-0 space-y-0.5">
						<p className="flex flex-wrap items-center gap-x-2 gap-y-1">
							<span className="font-medium">Shared face templates</span>
							{d.sharingApprovedAt ? (
								<span className="border-present/25 bg-present-soft text-present inline-flex h-5 items-center rounded-md border px-1.5 text-xs font-medium">
									Approved
								</span>
							) : (
								<span className="text-muted-foreground inline-flex h-5 items-center rounded-md border border-dashed px-1.5 text-xs font-medium">
									Not approved
								</span>
							)}
						</p>
						<p className="text-muted-foreground text-xs">
							{d.sharingFingerprint ? (
								<>
									Key fingerprint{" "}
									<span className="text-foreground font-mono tracking-wide">{d.sharingFingerprint}</span>
								</>
							) : (
								"Waiting for the kiosk to send its key. Update its software and let it connect."
							)}
						</p>
					</div>
					{canManage && d.sharingFingerprint ? (
						d.sharingApprovedAt ? (
							<Button variant="ghost" size="sm" onClick={() => onAction("unshare")}>
								Stop sharing
							</Button>
						) : (
							<Button variant="outline" size="sm" onClick={() => onAction("share")}>
								Approve
							</Button>
						)
					) : null}
				</div>
			) : null}
		</li>
	);
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="min-w-0">{children}</dd>
		</div>
	);
}
