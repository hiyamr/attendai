"use client";

import { RouteError } from "../_list/route-states";

export default function AttendanceError({ error, retry }: { error: unknown; retry: () => void }) {
	return <RouteError error={error} retry={retry} what="attendance" />;
}
