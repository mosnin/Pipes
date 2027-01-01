import "server-only";
import { store } from "@/lib/convex/store";

/** Local development only. Admetos always chooses the organization at the issuer. */
export const DEV_WORKSPACE_COOKIE = "fabric_local_workspace";

export function localWorkspaces(externalId: string) {
  const db = store.readDb();
  const user = db.users.find((u) => u.externalId === externalId);
  if (!user) return [];
  return db.workspaces.flatMap((w) => {
    const member = db.memberships.find((m) => m.userId === user.id && m.workspaceId === w.id);
    return member && !w.admetosOrgId ? [{ id: w.id, name: w.name, role: member.role }] : [];
  });
}

export function createLocalWorkspace(externalId: string, name: string) {
  const db = store.readDb();
  const user = db.users.find((u) => u.externalId === externalId);
  if (!user || !name.trim() || name.length > 80 || db.workspaces.length >= 50) return null;
  const id = store.createId("wks");
  const at = new Date().toISOString();
  db.workspaces.push({ id, ownerId: user.id, name: name.trim(), slug: id, plan: "Free", createdAt: at });
  db.memberships.push({ id: store.createId("mem"), workspaceId: id, userId: user.id, role: "Owner", createdAt: at });
  db.planState.push({ workspaceId: id, plan: "Free", status: "trialing", updatedAt: at });
  store.writeDb(db);
  return id;
}
