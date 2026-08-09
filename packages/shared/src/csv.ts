export function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
	const escapeCell = (value: string | number | boolean | null | undefined) => {
		if (value === null || value === undefined) return "";
		let text = String(value);
		if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
		return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
	};
	return [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

/** RFC 4180 parser: quoted fields, escaped quotes, CRLF or LF line endings, optional BOM. */
export function parseCsv(input: string): string[][] {
	const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else quoted = false;
			} else field += char;
			continue;
		}
		if (char === '"' && field === "") quoted = true;
		else if (char === ",") {
			row.push(field);
			field = "";
		} else if (char === "\n" || char === "\r") {
			if (char === "\r" && text[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += char;
	}
	if (field !== "" || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function csvRecords(input: string): { headers: string[]; records: Record<string, string>[] } {
	const [headerRow = [], ...body] = parseCsv(input);
	const headers = headerRow.map((h) =>
		h
			.trim()
			.toLowerCase()
			.replace(/[\s-]+/g, "_"),
	);
	const records = body.map((cells) =>
		Object.fromEntries(headers.map((header, index) => [header, (cells[index] ?? "").trim()])),
	);
	return { headers, records };
}
