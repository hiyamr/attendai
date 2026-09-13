"use client";

import { Button } from "@attendai/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@attendai/ui/components/dropdown-menu";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useCan } from "@/components/app/org-context";
import { api } from "@/lib/api";

import { archiveCopy } from "./archive-copy";

export function StudentRowMenu({ id, name, archived }: { id: string; name: string; archived: boolean }) {
	const router = useRouter();
	const canEdit = useCan("students.write");
	const canArchive = useCan("students.archive");
	const [confirm, setConfirm] = useState(false);
	const copy = archiveCopy(name, archived);

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} />}
				>
					<MoreHorizontal />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-48">
					<DropdownMenuItem onClick={() => router.push(`/app/students/${id}` as never)}>
						<UserRound />
						Open profile
					</DropdownMenuItem>
					{canEdit ? (
						<DropdownMenuItem onClick={() => router.push(`/app/students/${id}/edit` as never)}>
							<Pencil />
							Edit details
						</DropdownMenuItem>
					) : null}
					{canArchive ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								variant={archived ? "default" : "destructive"}
								onClick={() => setConfirm(true)}
							>
								{archived ? <ArchiveRestore /> : <Archive />}
								{archived ? "Restore student" : "Archive student"}
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				open={confirm}
				onOpenChange={setConfirm}
				title={copy.title}
				description={copy.description}
				confirmLabel={copy.confirm}
				destructive={!archived}
				onConfirm={async () => {
					await api(`/students/${id}/archive`, { method: "POST", json: { archived: !archived } });
					toast.success(archived ? `${name} is active again.` : `${name} has been archived.`);
					router.refresh();
				}}
			/>
		</>
	);
}
