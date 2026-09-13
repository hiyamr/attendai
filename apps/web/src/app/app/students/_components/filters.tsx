"use client";

import { SearchFilter, SelectFilter } from "../../_list/controls";

export function StudentFilters({ groups }: { groups: { id: string; name: string }[] }) {
	return (
		<div className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap">
			<SearchFilter
				label="Search students"
				placeholder="Search by name or code"
				className="sm:col-span-2 lg:w-72"
			/>
			<SelectFilter
				param="groupId"
				label="Group"
				allLabel="All groups"
				options={groups.map((g) => ({ value: g.id, label: g.name }))}
				className="lg:w-48"
			/>
			<SelectFilter
				param="status"
				label="Status"
				defaultValue="active"
				options={[
					{ value: "active", label: "Active students" },
					{ value: "archived", label: "Archived students" },
					{ value: "all", label: "Active and archived" },
				]}
				className="lg:w-48"
			/>
			<SelectFilter
				param="biometric"
				label="Face verification"
				allLabel="Any face verification"
				options={[
					{ value: "consented", label: "Consent recorded" },
					{ value: "enrolled", label: "Enrolled on a device" },
					{ value: "not_consented", label: "No consent" },
				]}
				className="sm:col-span-2 lg:w-52"
			/>
		</div>
	);
}
