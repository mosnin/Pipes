/** Run admission is shared by the server-side Convex mutation and the local store.
 * Keep this module independent of the application runtime and Node built-ins. */
export const USAGE_KIND = "usage_event";
export const FREE_MONTHLY_RUNS = 100;
export const START_METRIC = "run_started";

type Row = { kind: string; workspaceId: string; refId?: string; id: string; data: unknown };
export type ExistingUsage = { data: unknown };

export function startWindow(workspaceId: string, inserts: Row[] = []) {
  const meter = inserts.filter(row => row.kind === USAGE_KIND);
  const entry = meter[0];
  const value = entry?.data as { metric?: unknown; quantity?: unknown; month?: unknown; at?: unknown } | undefined;
  if (meter.length !== 1 || entry.workspaceId !== workspaceId || !entry.id.startsWith("use_start_") ||
      value?.metric !== START_METRIC || value.quantity !== 1 ||
      typeof value.month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value.month) ||
      typeof value.at !== "string" || !value.at.startsWith(value.month + "-") ||
      entry.refId !== workspaceId + ":" + value.month) {
    throw new Error("invalid_run_meter");
  }
  return entry.refId;
}

/** Existing events may represent multiple units. At most 100 valid
 * positive rows can exhaust a month, even after a plan downgrade. */
export function runFits(rows: ExistingUsage[]): boolean {
  let used = 0;
  for (const row of rows) {
    const quantity = (row.data as { quantity?: number } | null)?.quantity;
    if (quantity === undefined || !Number.isSafeInteger(quantity) || quantity < 1) return false;
    used += quantity;
    if (used >= FREE_MONTHLY_RUNS) return false;
  }
  return true;
}
