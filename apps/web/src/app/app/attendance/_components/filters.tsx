"use client";

import { DateFilter, SearchFilter, SelectFilter } from "../../_list/controls";

export function AttendanceFilters({ groups }: { groups: { id: string; name: string }[] }) {
	return (
		<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:flex xl:flex-wrap">
			<SearchFilter
				label="Search attendance"
				placeholder="Student, code or session"
				className="sm:col-span-2 lg:col-span-3 xl:w-64"
			/>
			<SelectFilter
				param="groupId"
				label="Group"
				allLabel="All groups"
				options={groups.map((g) => ({ value: g.id, label: g.name }))}
				className="xl:w-44"
			/>
			<SelectFilter
				param="status"
				label="Status"
				allLabel="Any status"
				options={[
					{ value: "present", label: "Present" },
					{ value: "late", label: "Late" },
					{ value: "absent", label: "Absent" },
					{ value: "excused", label: "Excused" },
					{ value: "not_recorded", label: "Not recorded" },
				]}
				className="xl:w-40"
			/>
			<SelectFilter
				param="method"
				label="Check-in method"
				allLabel="Any method"
				options={[
					{ value: "face", label: "Face verification" },
					{ value: "pin", label: "PIN" },
					{ value: "manual", label: "Manual" },
				]}
				className="xl:w-44"
			/>
			<DateFilter param="from" label="From" className="xl:w-48" />
			<DateFilter param="to" label="To" className="xl:w-44" />
		</div>
	);
}
