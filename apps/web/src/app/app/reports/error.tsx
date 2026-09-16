"use client";

import { RouteError } from "../_list/route-states";

export default function ReportsError({ error, retry }: { error: unknown; retry: () => void }) {
	return <RouteError error={error} retry={retry} what="the report" />;
}
