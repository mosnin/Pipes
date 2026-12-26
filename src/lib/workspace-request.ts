/** Bind reads and mutations to the organization displayed when this tab was opened. */
export function workspaceHeaders(): Record<string, string> {
  if (typeof document === "undefined") return {};
  const id = document.querySelector<HTMLElement>("[data-fabric-workspace]")?.dataset.fabricWorkspace;
  return id ? { "X-Fabric-Workspace": id } : {};
}
