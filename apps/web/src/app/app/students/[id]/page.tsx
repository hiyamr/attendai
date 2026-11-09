import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import { UserRoundCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { GroupSwatch } from "@/components/app/group";
import { EmptyNote, PageHeader, Section } from "@/components/app/page-header";
import { MethodLabel, StatusPill } from "@/components/app/status";
import { formatDate, formatDateTime, formatDayDate, formatPercent, formatTime } from "@/lib/format";
import { getMemberContext, requirePage } from "@/server/context";
import { sharedKioskCount } from "@/server/services/face-sharing";
import { getSettings } from "@/server/services/organisation";
import { getStudent } from "@/server/services/students";

import { loadOr404 } from "../../_list/server";
import { FaceEnrol } from "../_components/face-enrol";
import { FaceState } from "../_components/face-state";
import { ConsentControls, PinControls, ProfileActions } from "../_components/profile-controls";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
	const ctx = await getMemberContext();
	if (!ctx) return { title: "Student" };
	const { id } = await params;
	try {
		const student = await getStudent(ctx, id);
		return { title: student.name };
	} catch {
		return { title: "Student" };
	}
}

export default async function StudentPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ "ask-consent"?: string }>;
}) {
	const ctx = await requirePage("students.read");
	const { id } = await params;
	const askConsent = (await searchParams)["ask-consent"] === "1";
	const [student, settings, sharedKiosks] = await Promise.all([
		loadOr404(getStudent(ctx, id)),
		getSettings(ctx.organizationId),
		sharedKioskCount(ctx.organizationId, id),
	]);
	const sharingOffered = settings.faceSharingEnabled && settings.biometricEnabled;
	const sharing = student.biometricConsent && student.consentCoversSharing;
	const tz = settings.timezone;
	const archived = Boolean(student.archivedAt);
	const ref = { id: student.id, name: student.name };
	const summary = student.attendance;
	const currentGroups = student.groups.filter((g) => !g.leftAt);
	const pastGroups = student.groups.filter((g) => g.leftAt);
	const activeEnrolments = student.enrolments.filter((e) => !e.removedAt);

	return (
		<div>
			<PageHeader
				back={{ href: "/app/students", label: "Students" }}
				title={
					<span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
						{student.name}
						<span className="text-muted-foreground tabular text-base font-normal">{student.code}</span>
					</span>
				}
				description={
					archived
						? `Archived on ${formatDate(student.archivedAt as Date, tz)}. They are not expected at sessions and cannot check in.`
						: student.email
							? student.email
							: `Added on ${formatDate(student.createdAt, tz)}`
				}
				actions={<ProfileActions student={ref} archived={archived} hasPin={Boolean(student.pin)} />}
			>
				{archived ? (
					<p className="text-muted-foreground w-fit rounded-md border border-dashed px-2.5 py-1 text-sm">
						Archived student
					</p>
				) : null}
			</PageHeader>

			<div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
				<div className="min-w-0 space-y-6">
					<Section
						title="Attendance"
						description="Sessions that were held. Excused absences don't count against the rate and late counts as attended."
					>
						<dl className="grid grid-cols-3 gap-x-4 gap-y-3 px-4 py-4 sm:grid-cols-6">
							<Stat label="Rate" value={formatPercent(summary?.rate ?? null)} strong />
							<Stat label="Present" value={summary?.present ?? 0} />
							<Stat label="Late" value={summary?.late ?? 0} />
							<Stat label="Absent" value={summary?.absent ?? 0} />
							<Stat label="Excused" value={summary?.excused ?? 0} />
							<Stat label="Not recorded" value={summary?.notRecorded ?? 0} />
						</dl>
					</Section>

					<Section title="History" description="Most recent first, including sessions in the next two weeks">
						{student.history.length === 0 ? (
							<EmptyNote title="No sessions yet">
								{currentGroups.length
									? "Sessions for their groups will show here once they are scheduled."
									: "Add them to a group so they are expected at its sessions."}
							</EmptyNote>
						) : (
							<Table>
								<caption className="sr-only">Attendance history for {student.name}</caption>
								<TableHeader>
									<TableRow className="hover:bg-transparent">
										<TableHead className="text-muted-foreground pl-4">Session</TableHead>
										<TableHead className="text-muted-foreground hidden sm:table-cell">Date</TableHead>
										<TableHead className="text-muted-foreground">Status</TableHead>
										<TableHead className="text-muted-foreground hidden md:table-cell">Method</TableHead>
										<TableHead className="text-muted-foreground pr-4">
											<span className="sr-only">Tutor decision</span>
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{student.history.map((h) => (
										<TableRow key={h.sessionId}>
											<TableCell className="max-w-0 py-2.5 pl-4 sm:max-w-none">
												<Link
													href={`/app/sessions/${h.sessionId}` as never}
													className={cn(
														"block truncate font-medium underline-offset-4 hover:underline",
														h.sessionStatus === "cancelled" && "text-muted-foreground line-through",
													)}
												>
													{h.title}
												</Link>
												<span className="text-muted-foreground tabular block truncate text-xs">
													<span className="sm:hidden">{formatDayDate(h.startsAt, tz)} · </span>
													{h.groupName ?? "One-off session"}
												</span>
											</TableCell>
											<TableCell className="text-muted-foreground tabular hidden sm:table-cell">
												{formatDayDate(h.startsAt, tz)}, {formatTime(h.startsAt, tz)}
											</TableCell>
											<TableCell>
												{h.sessionStatus === "cancelled" ? (
													<span className="text-muted-foreground text-sm">Cancelled</span>
												) : h.sessionStatus === "scheduled" ? (
													<span className="text-muted-foreground inline-flex h-6 items-center rounded-[5px] border border-dashed px-1.5 text-xs">
														{h.startsAt > new Date() ? "Upcoming" : "Not held"}
													</span>
												) : (
													<StatusPill status={h.status} />
												)}
											</TableCell>
											<TableCell className="hidden md:table-cell">
												<MethodLabel method={h.method} />
											</TableCell>
											<TableCell className="pr-4 text-right">
												{h.manuallyOverridden ? (
													<Link
														href={`/app/sessions/${h.sessionId}` as never}
														className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm text-xs outline-none focus-visible:ring-2"
														title="Set or corrected by a tutor. Device check-ins never override it."
													>
														<UserRoundCheck className="size-3.5" aria-hidden />
														<span className="hidden lg:inline">Tutor decision</span>
														<span className="sr-only lg:hidden">Tutor decision</span>
													</Link>
												) : null}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}
					</Section>
				</div>

				<div className="min-w-0 space-y-6">
					<Section title="Groups">
						{student.groups.length === 0 ? (
							<EmptyNote title="Not in a group">Edit their details to add them to a group.</EmptyNote>
						) : (
							<ul className="divide-y">
								{[...currentGroups, ...pastGroups].map((g) => (
									<li key={g.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
										<GroupSwatch colour={g.colour} />
										<Link
											href={`/app/groups/${g.groupId}` as never}
											className={cn(
												"min-w-0 flex-1 truncate underline-offset-4 hover:underline",
												g.leftAt && "text-muted-foreground",
											)}
										>
											{g.name}
										</Link>
										<span className="text-muted-foreground tabular text-right text-xs">
											{g.leftAt
												? `${formatDate(g.joinedAt, tz)} to ${formatDate(g.leftAt, tz)}`
												: `Joined ${formatDate(g.joinedAt, tz)}`}
										</span>
									</li>
								))}
							</ul>
						)}
					</Section>

					<Section
						title="PIN"
						actions={<PinControls student={ref} hasPin={Boolean(student.pin)} archived={archived} />}
					>
						<p className="px-4 py-3 text-sm">
							{student.pin ? (
								<>
									PIN set on {formatDate(student.pin.setAt, tz)}.{" "}
									<span className="text-muted-foreground">
										It is stored as a one-way hash, so nobody can look it up. Reset it if they forget.
									</span>
								</>
							) : (
								<span className="text-muted-foreground">
									No PIN yet. Without one they can still check in by face, if enrolled, or with a tutor.
								</span>
							)}
						</p>
					</Section>

					<Section
						title="Face verification"
						actions={
							<ConsentControls
								student={ref}
								consent={student.biometricConsent}
								sharing={sharing}
								sharingOffered={sharingOffered}
								archived={archived}
								hasEmail={Boolean(student.email)}
								askOnOpen={askConsent && settings.biometricEnabled}
							/>
						}
					>
						<div className="space-y-3 px-4 py-3 text-sm">
							<div className="flex flex-wrap items-center gap-2">
								<FaceState consent={student.biometricConsent} enrolled={activeEnrolments.length > 0} />
								{student.consentUpdatedAt ? (
									<span className="text-muted-foreground text-xs">
										Updated {formatDate(student.consentUpdatedAt, tz)}
									</span>
								) : null}
							</div>
							<p className="text-muted-foreground">
								Optional, and only for adult volunteers who agree. Enrol them at the kiosk, or here when this
								page is open on the kiosk computer.{" "}
								{sharing && sharingOffered
									? "They agreed to sharing, so once enrolled their encrypted template also goes to your other approved kiosks."
									: "The face data stays on that device."}{" "}
								PIN and tutor check-in always work instead.
							</p>
							{sharingOffered && student.biometricConsent ? (
								<p className="text-sm">
									{sharing
										? sharedKiosks > 0
											? `Shared with ${sharedKiosks} approved ${sharedKiosks === 1 ? "kiosk" : "kiosks"}.`
											: "Agreed to sharing. Not shared yet: enrol them on an approved kiosk."
										: "Not shared with other kiosks."}
								</p>
							) : null}
							{settings.biometricEnabled ? (
								<FaceEnrol
									studentId={student.id}
									studentName={student.name}
									consent={student.biometricConsent}
									archived={archived}
								/>
							) : null}
						</div>
						<div className="border-t px-4 py-3">
							<h3 className="text-sm font-medium">Enrolled on devices</h3>
							{student.enrolments.length === 0 ? (
								<p className="text-muted-foreground mt-1 text-sm">Not enrolled on any device.</p>
							) : (
								<ul className="mt-2 space-y-1.5 text-sm">
									{student.enrolments.map((e) => (
										<li
											key={`${e.deviceId}-${e.enrolledAt.toISOString()}`}
											className="flex justify-between gap-3"
										>
											<span className={cn("truncate", e.removedAt && "text-muted-foreground line-through")}>
												{e.deviceName}
											</span>
											<span className="text-muted-foreground tabular shrink-0 text-xs">
												{e.removedAt
													? `Removed ${formatDate(e.removedAt, tz)}`
													: `Enrolled ${formatDate(e.enrolledAt, tz)}`}
											</span>
										</li>
									))}
								</ul>
							)}
						</div>
						<div className="border-t px-4 py-3">
							<h3 className="text-sm font-medium">Consent history</h3>
							{student.consents.length === 0 ? (
								<p className="text-muted-foreground mt-1 text-sm">No consent has been recorded.</p>
							) : (
								<ol className="mt-2 space-y-2.5 text-sm">
									{student.consents.map((c) => (
										<li key={c.id}>
											<p>
												<span className="font-medium">
													{c.kind === "sharing"
														? c.action === "granted"
															? "Agreed to use on other kiosks"
															: "Stopped use on other kiosks"
														: c.method === "student_link"
															? c.action === "granted"
																? "Agreed by the student"
																: "Withdrawn by the student"
															: c.method === "paper_form"
																? "Recorded from a signed form"
																: c.action === "granted"
																	? "Consent recorded"
																	: "Consent withdrawn"}
												</span>
												<span className="text-muted-foreground">
													{c.method === "student_link"
														? `, on their consent link, ${formatDateTime(c.createdAt, tz)}`
														: ` by ${c.recordedBy ?? "a former member"}, ${formatDateTime(c.createdAt, tz)}`}
												</span>
												{c.noticeVersion || (c.kind === "biometric" && c.coversSharing) ? (
													<span className="text-muted-foreground block text-xs">
														{[
															c.noticeVersion ? `Notice version ${c.noticeVersion}` : null,
															c.kind === "biometric" && c.coversSharing ? "Includes other kiosks" : null,
														]
															.filter(Boolean)
															.join(". ")}
													</span>
												) : null}
											</p>
											{c.evidence ? <p className="text-muted-foreground text-xs">{c.evidence}</p> : null}
										</li>
									))}
								</ol>
							)}
						</div>
					</Section>

					<Section
						title="Notes"
						actions={
							!archived ? (
								<Link
									href={`/app/students/${student.id}/edit` as never}
									className="text-primary text-sm underline-offset-4 hover:underline"
								>
									Edit
								</Link>
							) : null
						}
					>
						<p className="px-4 py-3 text-sm whitespace-pre-wrap">
							{student.notes || <span className="text-muted-foreground">No notes.</span>}
						</p>
					</Section>
				</div>
			</div>
		</div>
	);
}

function Stat({ label, value, strong }: { label: string; value: number | string; strong?: boolean }) {
	return (
		<div>
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className={cn("tabular", strong ? "text-lg font-semibold" : "text-lg font-medium")}>
				{typeof value === "number" ? value.toLocaleString("en-GB") : value}
			</dd>
		</div>
	);
}
