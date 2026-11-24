import { Input } from "@attendai/ui/components/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import type { Metadata } from "next";
import Link from "next/link";

import { formatDate } from "@/lib/format";
import { requirePlatformAdminPage } from "@/server/platform";
import { listOrganisations } from "@/server/services/platform-admin";

export const metadata: Metadata = { title: "Organisations" };

const TZ = "Europe/London";

export default async function AdminOrganisationsPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string }>;
}) {
	const actor = await requirePlatformAdminPage();
	if (!actor) return null;
	const { q } = await searchParams;
	const organisations = await listOrganisations(actor, q);
	return (
		<div className="space-y-5">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold tracking-[-0.02em]">Organisations</h1>
					<p className="text-muted-foreground text-sm">
						Members, devices and activity. Attendance and student details aren&apos;t shown here.
					</p>
				</div>
				<form className="w-full max-w-xs">
					<Input
						name="q"
						defaultValue={q ?? ""}
						placeholder="Search by name or slug"
						aria-label="Search organisations"
					/>
				</form>
			</div>
			<div className="bg-surface overflow-x-auto rounded-lg border">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Organisation</TableHead>
							<TableHead className="text-right">Members</TableHead>
							<TableHead className="text-right">Students</TableHead>
							<TableHead className="text-right">Active devices</TableHead>
							<TableHead>Last activity</TableHead>
							<TableHead>Status</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{organisations.length === 0 ? (
							<TableRow>
								<TableCell colSpan={6} className="text-muted-foreground py-6 text-center">
									No organisations found.
								</TableCell>
							</TableRow>
						) : null}
						{organisations.map((org) => (
							<TableRow key={org.id}>
								<TableCell>
									<Link href={`/admin/organisations/${org.id}`} className="font-medium hover:underline">
										{org.name}
									</Link>
									<span className="text-muted-foreground block text-xs">{org.slug}</span>
								</TableCell>
								<TableCell className="tabular text-right">{org.members}</TableCell>
								<TableCell className="tabular text-right">{org.students}</TableCell>
								<TableCell className="tabular text-right">{org.activeDevices}</TableCell>
								<TableCell className="text-sm">
									{org.lastActivity ? formatDate(org.lastActivity, TZ) : "None yet"}
								</TableCell>
								<TableCell>
									{org.suspendedAt ? (
										<span className="border-absent/30 bg-absent-soft text-absent rounded-[5px] border px-1.5 text-xs">
											Suspended
										</span>
									) : (
										<span className="text-muted-foreground text-xs">Active</span>
									)}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</div>
	);
}
