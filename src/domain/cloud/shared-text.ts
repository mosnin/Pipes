import { looksSecret } from "@/domain/memory/secret-patterns";
import { RunError } from "@/domain/runs/engine";
import { invalid } from "./plan";

/** Shared work packets and summaries must never become a credential store. */
export function checkSharedText(value: unknown) {
  const encoded = JSON.stringify(value);
  if (looksSecret(encoded) || /(?:^|[^\w])(?:NEO4J_PASSWORD|ADMETOS_CLIENT_SECRET|PIPES_CONVEX_SERVER_KEY|CLOUDFLARE_API_TOKEN|OPENAI_API_KEY)\s*[=:]\s*\S+/i.test(encoded)) {
    throw new RunError("looks_secret", "Use a connection for credentials. Keep only its reference in shared work.");
  }
  if (new TextEncoder().encode(encoded).length > 245_760) invalid("Split this request into smaller systems.");
}

/** A file or an argument list may cross a workspace boundary. */
export function checkTransfer(plan: unknown) {
  checkSharedText(plan);
  const encoded = JSON.stringify(plan);
  if (/(?:password|client[_-]?secret|api[_-]?key|access[_-]?token|authorization)\s*[:=]\s*["']?\S+/i.test(encoded) ||
      /\b[a-z][\w+.-]*:\/\/[^/\s"]+@/i.test(encoded)) {
    invalid("Keep credentials out of shared files. Use a connection reference.");
  }
}
