/** In-process notifications for the file-backed development server. No event payloads. */
const runtime = globalThis as typeof globalThis & { fabricChanges?: Map<string, Set<() => void>> };
const listeners = runtime.fabricChanges ??= new Map<string, Set<() => void>>();

export function observeLocal(id: string, notify: () => void) {
  const group = listeners.get(id) ?? new Set<() => void>();
  listeners.set(id, group);
  group.add(notify);
  return () => {
    group.delete(notify);
    if (!group.size) listeners.delete(id);
  };
}

export function invalidateLocal(id: string) {
  for (const notify of listeners.get(id) ?? []) notify();
}
