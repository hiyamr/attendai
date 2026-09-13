export function archiveCopy(name: string, archived: boolean) {
	return archived
		? {
				title: `Restore ${name}?`,
				description:
					"They go back on the register for their groups' upcoming sessions and can check in again.",
				confirm: "Restore student",
			}
		: {
				title: `Archive ${name}?`,
				description:
					"They come off the register for upcoming sessions and can no longer check in. Their attendance history is kept, and you can restore them later.",
				confirm: "Archive student",
			};
}
