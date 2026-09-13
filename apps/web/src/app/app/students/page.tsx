import { can } from "@attendai/shared/permissions";
import { buttonVariants } from "@attendai/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { Download, FileUp, KeyRound, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ButtonLink } from "@/components/app/button-link";

import { GroupTag } from "@/components/app/group";
import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { formatDate, formatPercent, plural } from "@/lib/format";
import { getMemberContext } from "@/server/context";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";
import { listStudents, studentListSchema } from "@/server/services/students";

import { ClearFilters, Pagination, SortHeader } from "../_list/controls";
import { firstParams, parseLoose, type RawSearchParams } from "../_list/search-params";
import { FaceState } from "./_components/face-state";
import { StudentFilters } from "./_components/filters";
import { StudentRowMenu } from "./_components/row-menu";

export const metadata: Metadata = { title: "Students" };

export default async function StudentsPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const query = parseLoose(studentListSchema, firstParams(await searchParams));
	const [list, groups, settings] = await Promise.all([
		listStudents(ctx, query),
		groupOptions(ctx),
		getSettings(ctx.organizationId),
	]);
	const tz = settings.timezone;
	const filtered = Boolean(query.q || query.groupId || query.biometric || query.status !== "active");
	const canWrite = can(ctx.role, "students.write");
	const exportHref =
		query.status === "active" ? "/api/v1/students/export" : "/api/v1/students/export?includeArchived=true";

	return (
		<div>
			<PageHeader
				title="Students"
				description={
					ctx.role === "tutor"
						? "Students in the groups you teach."
						: "Everyone who can be expected at a session. Archived students keep their history."
				}
				actions={
					<>
						{can(ctx.role, "students.export") ? (
							<a href={exportHref} download className={buttonVariants({ variant: "outline" })}>
								<Download />
								Export CSV
							</a>
						) : null}
						{can(ctx.role, "students.import") ? (
							<ButtonLink variant="outline" href="/app/students/import">
								<FileUp />
								Import
							</ButtonLink>
						) : null}
						{canWrite ? (
							<ButtonLink href="/app/students/new">
								<UserPlus />
								Add student
							</ButtonLink>
						) : null}
					</>
				}
			/>

			<div className="space-y-3">
				<StudentFilters groups={groups} />

				<div className="bg-surface rounded-lg border">
					{list.items.length === 0 ? (
						list.total > 0 ? (
							<Pagination total={list.total} page={list.page} pageSize={list.pageSize} noun="student" />
						) : filtered ? (
							<EmptyNote
								title="No students match these filters"
								action={<ClearFilters keys={["q", "groupId", "status", "biometric"]} />}
							>
								Try a shorter search or a different group.
							</EmptyNote>
						) : (
							<EmptyNote
								title="No students yet"
								icon={UserPlus}
								action={
									canWrite ? <ButtonLink href="/app/students/new">Add your first student</ButtonLink> : null
								}
							>
								{ctx.role === "tutor"
									? "Students you add to your groups appear here."
									: "Add students one at a time, or import a CSV file if you already keep a list."}
							</EmptyNote>
						)
					) : (
						<>
							<Table>
								<caption className="sr-only">
									Students, {plural(list.total, "result")}. Column headers with buttons can be sorted.
								</caption>
								<TableHeader>
									<TableRow className="hover:bg-transparent">
										<SortHeader
											column="name"
											label="Name"
											sort={query.sort}
											dir={query.dir}
											className="pl-4"
										/>
										<SortHeader
											column="code"
											label="Code"
											sort={query.sort}
											dir={query.dir}
											className="hidden md:table-cell"
										/>
										<TableHead className="text-muted-foreground hidden sm:table-cell">Groups</TableHead>
										<SortHeader
											column="attendance"
											label="Attendance"
											sort={query.sort}
											dir={query.dir}
											align="right"
										/>
										<TableHead className="text-muted-foreground hidden lg:table-cell">PIN</TableHead>
										<TableHead className="text-muted-foreground hidden md:table-cell">
											Face verification
										</TableHead>
										<SortHeader
											column="created"
											label="Added"
											sort={query.sort}
											dir={query.dir}
											className="hidden xl:table-cell"
										/>
										<TableHead className="w-12 pr-4">
											<span className="sr-only">Actions</span>
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{list.items.map((s) => (
										<TableRow key={s.id}>
											<TableCell className="max-w-0 py-2.5 pl-4 sm:max-w-none">
												<Link
													href={`/app/students/${s.id}` as never}
													className="block truncate font-medium underline-offset-4 hover:underline"
												>
													{s.name}
												</Link>
												<span className="text-muted-foreground tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
													<span className="md:hidden">{s.code}</span>
													{s.archivedAt ? (
														<span className="text-foreground font-medium">Archived</span>
													) : null}
													<span className="truncate sm:hidden">
														{s.groups.length ? s.groups.map((g) => g.name).join(", ") : "No group"}
													</span>
												</span>
											</TableCell>
											<TableCell className="text-muted-foreground tabular hidden md:table-cell">
												{s.code}
											</TableCell>
											<TableCell className="hidden whitespace-normal sm:table-cell">
												{s.groups.length ? (
													<span className="flex flex-wrap gap-1">
														{s.groups.slice(0, 3).map((g) => (
															<GroupTag key={g.groupId} name={g.name} colour={g.colour} />
														))}
														{s.groups.length > 3 ? (
															<span className="text-muted-foreground self-center text-xs">
																+{s.groups.length - 3} more
															</span>
														) : null}
													</span>
												) : (
													<span className="text-muted-foreground text-sm">No group</span>
												)}
											</TableCell>
											<TableCell className="tabular text-right">
												{s.attendance?.rate === null || s.attendance?.rate === undefined ? (
													<span className="text-muted-foreground">No sessions yet</span>
												) : (
													<span
														className={
															s.attendance.rate < settings.attentionMinimumRate
																? "text-absent font-medium"
																: undefined
														}
													>
														{formatPercent(s.attendance.rate)}
													</span>
												)}
											</TableCell>
											<TableCell className="hidden lg:table-cell">
												{s.hasPin ? (
													<span className="inline-flex items-center gap-1.5 text-sm">
														<KeyRound className="text-muted-foreground size-3.5" aria-hidden />
														Set
													</span>
												) : (
													<span className="text-muted-foreground text-sm">Not set</span>
												)}
											</TableCell>
											<TableCell className="hidden md:table-cell">
												<FaceState consent={s.biometricConsent} enrolled={s.enrolled} />
											</TableCell>
											<TableCell className="text-muted-foreground tabular hidden xl:table-cell">
												{formatDate(s.createdAt, tz)}
											</TableCell>
											<TableCell className="pr-4 text-right">
												<StudentRowMenu id={s.id} name={s.name} archived={Boolean(s.archivedAt)} />
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							<Pagination total={list.total} page={list.page} pageSize={list.pageSize} noun="student" />
						</>
					)}
				</div>
			</div>
		</div>
	);
}
