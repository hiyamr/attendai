import Dexie, { type Table } from "dexie";

export type Snapshot<T = unknown> = {
	key: string;
	organizationId: string;
	userId: string;
	data: T;
	savedAt: number;
	expiresAt: number;
};

export type KioskSetting = { key: string; value: string; updatedAt: number };

class AttendLocalDb extends Dexie {
	snapshots!: Table<Snapshot, string>;
	kiosk!: Table<KioskSetting, string>;

	constructor() {
		super("attendai");
		this.version(1).stores({
			snapshots: "key, organizationId, userId, expiresAt",
			kiosk: "key",
		});
	}
}

let instance: AttendLocalDb | null = null;

export function localDb(): AttendLocalDb {
	if (typeof indexedDB === "undefined") throw new Error("IndexedDB is not available");
	instance ??= new AttendLocalDb();
	return instance;
}

const SNAPSHOT_TTL_MS = 72 * 3600_000;

/** Stores a read-only copy of data the signed-in member already loaded, scoped to that member and organisation. */
export async function saveSnapshot<T>(
	name: string,
	scope: { organizationId: string; userId: string },
	data: T,
) {
	const now = Date.now();
	await localDb().snapshots.put({
		key: `${scope.organizationId}:${scope.userId}:${name}`,
		organizationId: scope.organizationId,
		userId: scope.userId,
		data,
		savedAt: now,
		expiresAt: now + SNAPSHOT_TTL_MS,
	});
}

export async function readSnapshot<T>(
	name: string,
	scope: { organizationId: string; userId: string },
): Promise<Snapshot<T> | null> {
	const row = await localDb().snapshots.get(`${scope.organizationId}:${scope.userId}:${name}`);
	if (!row) return null;
	if (row.expiresAt < Date.now()) {
		await localDb().snapshots.delete(row.key);
		return null;
	}
	return row as Snapshot<T>;
}

export async function latestSnapshotScope(): Promise<{ organizationId: string; userId: string } | null> {
	const rows = await localDb().snapshots.orderBy("expiresAt").reverse().limit(1).toArray();
	const row = rows[0];
	if (!row || row.expiresAt < Date.now()) return null;
	return { organizationId: row.organizationId, userId: row.userId };
}

/** Called on sign-out and organisation switch so cached personal data does not outlive the session. */
export async function clearLocalData() {
	await localDb().snapshots.clear();
}

export async function getKioskSetting(key: string): Promise<string | null> {
	return (await localDb().kiosk.get(key))?.value ?? null;
}

export async function setKioskSetting(key: string, value: string | null) {
	if (value === null) await localDb().kiosk.delete(key);
	else await localDb().kiosk.put({ key, value, updatedAt: Date.now() });
}
