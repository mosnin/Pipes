import "server-only";
import { ConvexClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import { serverSecretFrom } from "@/lib/convex/serverSecret";
import { observeLocal } from "./local-changes";

// Convex multiplexes equal subscriptions and deduplicates their reads.
let client: ConvexClient | undefined;
let readers = 0;
function watch(workspaceId: string, provider: boolean, changed: () => void, failure: () => void) {
  if (!provider) return observeLocal(workspaceId, changed);
  const serverKey = serverSecretFrom(process.env);
  const url = process.env.CONVEX_URL;
  if (!serverKey || !url) throw new Error("Live updates unavailable");
  client ??= new ConvexClient(url, { logger: false });
  const unsubscribe = client.onUpdate(api.documents.cloudHead, { workspaceId, serverKey }, changed, failure);
  readers++;
  return () => {
    unsubscribe();
    if (--readers === 0) {
      void client?.close().catch(() => undefined);
      client = undefined;
    }
  };
}

/**
 * Stream invalidations only. Browsers refetch over the ordinary permission-checked API.
 * Short streams force a fresh membership check and release idle server connections.
 */
export function liveUpdates(workspaceId: string, provider: boolean, signal: AbortSignal) {
  let dispose = () => {};
  const encode = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let stop = () => {};
      let closed = false;
      let queued: ReturnType<typeof setTimeout> | undefined;
      const send = (message: string) => {
        if (!closed && (controller.desiredSize ?? 1) > 0) controller.enqueue(encode.encode(message + "\n\n"));
      };
      const change = () => {
        if (queued || closed) return;
        queued = setTimeout(() => {
          queued = undefined;
          send("data: changed");
        }, 250);
      };
      const keepAlive = setInterval(() => send(": keepalive"), 15_000);
      const end = setTimeout(() => close(), 115_000);
      dispose = () => {
        if (closed) return;
        closed = true;
        signal.removeEventListener("abort", close);
        clearInterval(keepAlive);
        clearTimeout(queued);
        clearTimeout(end);
        stop();
      };
      function close() {
        if (closed) return;
        dispose();
        controller.close();
      }
      if (signal.aborted) return close();
      signal.addEventListener("abort", close, { once: true });
      try {
        stop = watch(workspaceId, provider, change, close);
        send("retry: 2500\ndata: connected");
      } catch {
        close();
      }
    },
    cancel() { dispose(); }
  });
}
