import { cn } from "@attendai/ui/lib/utils";
import { PencilLine } from "lucide-react";
import { Fragment } from "react";

import { GroupTag } from "@/components/app/group";
import { MethodLabel, StatusPill } from "@/components/app/status";

type Row = {
	name: string;
	status: "present" | "late" | "absent" | "excused";
	method: "pin" | "face" | "manual" | null;
	time: string;
	correction?: { from: string; reason: string; by: string };
};

const ROWS: Row[] = [
	{ name: "Owen B.", status: "present", method: "pin", time: "15:52" },
	{ name: "Callum R.", status: "present", method: "manual", time: "15:57" },
	{ name: "Josh D.", status: "late", method: "pin", time: "16:12" },
	{
		name: "Leah W.",
		status: "excused",
		method: null,
		time: "–",
		correction: {
			from: "Absent",
			reason: "Dentist appointment, parent emailed before the session",
			by: "Ms Rowe",
		},
	},
];

/** A few rows of a session register as the tutor sees them, with one correction and its reason. */
export function RegisterSample({ className }: { className?: string }) {
	return (
		<div className={cn("bg-surface overflow-hidden rounded-lg border", className)}>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-3">
				<p className="text-sm font-medium">Example register</p>
				<GroupTag name="GCSE Maths" colour="moss" />
				<p className="text-muted-foreground tabular ml-auto text-xs">Thursday, 16:00–17:00</p>
			</div>
			<table className="w-full text-sm">
				<caption className="sr-only">Example register for a fictional GCSE Maths session</caption>
				<thead>
					<tr className="text-muted-foreground border-b text-left text-xs">
						<th scope="col" className="px-4 py-2 font-normal">
							Student
						</th>
						<th scope="col" className="px-2 py-2 font-normal">
							Status
						</th>
						<th scope="col" className="hidden px-2 py-2 font-normal sm:table-cell">
							How
						</th>
						<th scope="col" className="px-4 py-2 text-right font-normal">
							Time
						</th>
					</tr>
				</thead>
				<tbody>
					{ROWS.map((row) => (
						<Fragment key={row.name}>
							<tr className={cn("align-middle", !row.correction && "border-b last:border-b-0")}>
								<td className="px-4 py-3 font-medium">{row.name}</td>
								<td className="px-2 py-3">
									<StatusPill status={row.status} />
								</td>
								<td className="hidden px-2 py-3 sm:table-cell">
									<MethodLabel method={row.method} />
								</td>
								<td className="text-muted-foreground tabular px-4 py-3 text-right">{row.time}</td>
							</tr>
							{row.correction ? (
								<tr className="border-b last:border-b-0">
									<td colSpan={4} className="px-4 pb-3">
										<span className="bg-background/60 text-muted-foreground flex gap-2 rounded-md border border-dashed px-3 py-2 text-xs leading-5">
											<PencilLine className="mt-0.5 size-3.5 shrink-0" aria-hidden />
											<span>
												Changed from {row.correction.from} by {row.correction.by}. Reason:{" "}
												{row.correction.reason}.
											</span>
										</span>
									</td>
								</tr>
							) : null}
						</Fragment>
					))}
				</tbody>
			</table>
		</div>
	);
}
