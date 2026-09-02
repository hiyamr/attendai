"use client";

import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function GroupFilter({ groups, value }: { groups: { id: string; name: string }[]; value: string }) {
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	return (
		<NativeSelect
			aria-label="Filter by group"
			value={value}
			className="h-8 w-48"
			onChange={(event) => {
				const next = new URLSearchParams(params.toString());
				if (event.target.value) next.set("group", event.target.value);
				else next.delete("group");
				router.push(`${pathname}?${next.toString()}` as never);
			}}
		>
			<NativeSelectOption value="">All groups</NativeSelectOption>
			{groups.map((g) => (
				<NativeSelectOption key={g.id} value={g.id}>
					{g.name}
				</NativeSelectOption>
			))}
		</NativeSelect>
	);
}
