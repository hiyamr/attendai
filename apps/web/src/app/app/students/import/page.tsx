import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";
import { groupOptions } from "@/server/services/groups";

import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import students" };

export default async function ImportStudentsPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const allowed = can(ctx.role, "students.import");
	const groups = allowed ? await groupOptions(ctx) : [];

	return (
		<div>
			<PageHeader
				title="Import students"
				description="Upload a CSV file or paste rows from a spreadsheet. We check every row before anything is saved."
				back={{ href: "/app/students", label: "Students" }}
			/>
			{allowed ? (
				<ImportForm groups={groups} />
			) : (
				<div className="bg-surface rounded-lg border">
					<EmptyNote
						title="Only administrators can import students"
						action={
							<Link
								href="/app/students/new"
								className="text-primary text-sm underline-offset-4 hover:underline"
							>
								Add a student instead
							</Link>
						}
					>
						You can still add students to your groups one at a time.
					</EmptyNote>
				</div>
			)}
		</div>
	);
}
