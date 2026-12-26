import type { AuditRecord } from "@/lib/repositories/contracts";

/** Quote every field. Treat possible spreadsheet formulas as literal text,
 * even behind spaces or line breaks. Signed JSON is the machine format. */
export function csvField(s: string) {
  const safe = /^[\s\u0000-\u001f\uFEFF]*[=+@\-＝＋＠－]/u.test(s) || /^[\n\r\t]/.test(s) ? "'" + s : s;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function auditCsv(events: AuditRecord[]) {
  const fields = ["createdAt", "actorType", "actorId", "action", "targetType", "targetId", "outcome", "metadata"] as const;
  return [fields.join(","), ...events.map((event) => fields.map((key) => csvField(event[key] ?? "")).join(","))].join("\r\n") + "\r\n";
}
