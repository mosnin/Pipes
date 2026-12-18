/**
 * Tenancy rules for the shared document store, used by both backends
 * (convex/documents.ts and the mock repository) so they refuse the same
 * things. Pure, so the Convex runtime can import it.
 *
 * A document belongs to the workspace that wrote it first. A later write that
 * names another workspace is refused rather than moving the row, so one
 * workspace can never overwrite or take over another's document by reusing
 * its id. A list names the workspace it reads, or says out loud that it reads
 * every workspace (a system job such as the rails cron).
 */

export type DocumentListScope = { workspaceId: string; refId?: string } | { allWorkspaces: true; refId?: string };

export const FOREIGN_DOCUMENT = "forbidden: the document belongs to another workspace";
export const UNSCOPED_LIST = "forbidden: a document list must name a workspace or allWorkspaces";

/** Throws when a write would move an existing document into another workspace. */
export function assertDocumentWorkspace(existing: { workspaceId: string } | null | undefined, workspaceId: string): void {
  if (existing && existing.workspaceId !== workspaceId) throw new Error(FOREIGN_DOCUMENT);
}

/** The workspace a list reads, or null for a deliberate all-workspaces list. Throws on neither. */
export function listWorkspace(scope: { workspaceId?: string; allWorkspaces?: boolean }): string | null {
  if (typeof scope.workspaceId === "string" && scope.workspaceId) return scope.workspaceId;
  if (scope.allWorkspaces === true) return null;
  throw new Error(UNSCOPED_LIST);
}
