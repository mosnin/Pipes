import type { Version } from "./records";
import { MOUNT_KIND } from "./kinds";

/** One indexed row for each unique constituent, including transitive use.
 * Repeated mounts retain separate paths. Only identities cross this index. */
export function mounts(workspaceId: string, v: Version) {
  const grouped = new Map<string, string[]>();
  for (const f of v.hierarchy?.frames ?? []) {
    const paths = grouped.get(f.version) ?? [];
    paths.push(f.path);
    grouped.set(f.version, paths);
  }
  return [...grouped].map(([refId, paths]) => ({
    kind: MOUNT_KIND, id: v.id + "." + refId, refId, workspaceId,
    data: { parent: v.id, name: v.plan.name, state: v.state, child: refId, paths }
  }));
}
export type Mount = ReturnType<typeof mounts>[number]["data"];

export function usagePage(rows: Mount[], more: boolean, legacy: boolean) {
  return { items: rows, occurrences: rows.reduce((sum, r) => sum + r.paths.length, 0), more, legacy };
}
export type UsagePage = ReturnType<typeof usagePage>;
