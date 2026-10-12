import { can } from "@attendai/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyNote, PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";
import { groupOptions } from "@/server/services/groups";
import { getSettings } from "@/server/services/organisation";

import { StudentForm } from "../_components/student-form";

export const metadata: Metadata = { title: "Add student" };

export default async function NewStudentPage() {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const [groups, settings] = await Promise.all([groupOptions(ctx), getSettings(ctx.organizationId)]);
	const allowed = can(ctx.role, "students.write");
	const tutorWithoutGroups = ctx.role === "tutor" && groups.length === 0;

	return (
		<div>
			<PageHeader
				title="Add student"
				description="Enter their name now. You can set a PIN and enrol their face from their profile afterwards."
				back={{ href: "/app/students", label: "Students" }}
			/>
			{!allowed || tutorWithoutGroups ? (
				<div className="bg-surface rounded-lg border">
					<EmptyNote
						title={tutorWithoutGroups ? "You are not assigned to a group yet" : "You cannot add students"}
						action={
							<Link href="/app/students" className="text-primary text-sm underline-offset-4 hover:underline">
								Back to students
							</Link>
						}
					>
						{tutorWithoutGroups
							? "Tutors add students to their own groups. Ask an administrator to assign you to one."
							: "Ask an administrator to add them for you."}
					</EmptyNote>
				</div>
			) : (
				<StudentForm groups={groups} faceAvailable={settings.biometricEnabled} />
			)}
		</div>
	);
}
