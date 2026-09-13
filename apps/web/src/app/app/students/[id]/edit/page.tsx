import type { Metadata } from "next";

import { PageHeader } from "@/components/app/page-header";
import { getMemberContext } from "@/server/context";
import { groupOptions } from "@/server/services/groups";
import { getStudent } from "@/server/services/students";

import { loadOr404 } from "../../../_list/server";
import { StudentForm } from "../../_components/student-form";

export const metadata: Metadata = { title: "Edit student" };

export default async function EditStudentPage({ params }: { params: Promise<{ id: string }> }) {
	const ctx = await getMemberContext();
	if (!ctx) return null;
	const { id } = await params;
	const [student, groups] = await Promise.all([loadOr404(getStudent(ctx, id)), groupOptions(ctx)]);

	return (
		<div>
			<PageHeader
				title={`Edit ${student.name}`}
				back={{ href: `/app/students/${student.id}` as never, label: student.name }}
			/>
			<StudentForm
				groups={groups}
				student={{
					id: student.id,
					givenName: student.givenName,
					familyName: student.familyName,
					code: student.code,
					email: student.email,
					notes: student.notes,
					groupIds: student.groups.filter((g) => !g.leftAt).map((g) => g.groupId),
				}}
			/>
		</div>
	);
}
