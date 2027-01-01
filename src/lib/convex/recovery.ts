// Convex returns a function failure in a 200 envelope or as HTTP 560.
// A thrown mutation rolls back atomically. A transport failure can leave
// the outcome unknown, so never repeat on a network error or HTTP status.
const FAILED_FUNCTION = 560;
const maxDetails = 4096;
const maxCredits = 40;
const retryCost = 10;
const queries = new Set(["get","recent","byCreation","list","findWork","releaseHeaders","compareDecision","screenStatus","monthlyUsage"]);
const mutations = new Set(["applyProject","commit"]);
type Method = "read" | "write";
type Counters = {
  timeouts: number; attempts: number; responses: number;
  unavailable: number; limited: number; cancelled: number;
};
export type RecoveryReport = {
  since: string; read: Counters; write: Counters; available: number; ceiling: number;
};

function counters(): Counters {
  return {timeouts:0,attempts:0,responses:0,unavailable:0,limited:0,cancelled:0};
}

function operation(input: RequestInfo | URL, init?: RequestInit): Method | undefined {
  if (typeof input !== "string" || init?.method !== "POST" || typeof init.body !== "string") return;
  // Match the exact envelope prefix produced by convex/browser. This avoids
  // parsing a potentially large body or matching a path inside user data.
  const hit = /^\{"path":"documents:([A-Za-z]+)","format":"convex_encoded_json","args":\[/.exec(init.body.slice(0,110));
  if (!hit) return;
  if (input.endsWith("/api/query") && queries.has(hit[1])) return "read";
  if (input.endsWith("/api/mutation") && mutations.has(hit[1])) return "write";
}

// Leave the original stream intact for Convex. Do not retain the body,
// request ID, logs, address, workspace, arguments or an error sample.
async function verdict(response: Response): Promise<"success"|"timeout"|"unknown"> {
  if ((response.status !== FAILED_FUNCTION && response.status !== 200) || response.redirected || !response.body ||
      Number(response.headers.get("content-length")) > maxDetails ||
      !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) return "unknown";
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    reader = response.clone().body!.getReader();
    let size = 0, text = "";
    const decoder = new TextDecoder("utf-8",{fatal:true});
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > maxDetails) return "unknown";
      text += decoder.decode(chunk.value,{stream:true});
    }
    const envelope = JSON.parse(text + decoder.decode());
    if (response.status === 200 && envelope?.status === "success" &&
        Object.hasOwn(envelope,"value") && !Object.hasOwn(envelope,"errorMessage") &&
        !Object.hasOwn(envelope,"errorData")) return "success";
    if (envelope?.status !== "error" || Object.hasOwn(envelope,"errorData") ||
        Object.hasOwn(envelope,"value") || typeof envelope.errorMessage !== "string") return "unknown";
    return /^(?:\[Request ID: [0-9a-f]{8,64}\] )?Server Error\r?\nFunction execution timed out \(maximum duration: [1-9][0-9]{0,2}s\)\s*$/.test(envelope.errorMessage) ? "timeout" : "unknown";
  } catch {
    return "unknown";
  } finally {
    // A tee may wait for the original stream, so never await cancellation.
    void reader?.cancel().catch(()=>undefined);
  }
}

const jitter = () => new Promise<void>(resolve=>setTimeout(resolve,25+Math.floor(Math.random()*101)));

/** One retry per eligible call. A process earns at most one extra
 * attempt per ten small successful first responses, plus a burst of four. */
export function createRecovery(pause: () => Promise<void> = jitter, now = () => Date.now()) {
  const since = new Date(now()).toISOString();
  const read = counters(), write = counters();
  let credits = maxCredits;
  const transport: typeof globalThis.fetch = async (input,init) => {
    const kind = operation(input,init);
    const first = await globalThis.fetch(input,init);
    if (!kind) return first;
    const firstResult = await verdict(first);
    if (firstResult === "success") {
      credits = Math.min(maxCredits,credits+1);
      return first;
    }
    if (firstResult !== "timeout") return first;
    const stats = kind === "read" ? read : write;
    stats.timeouts++;
    if (init?.signal?.aborted) { stats.cancelled++; return first; }
    if (credits < retryCost) { stats.limited++; return first; }
    credits -= retryCost; // reserve before yielding to other callers
    await pause();
    if (init?.signal?.aborted) {
      credits = Math.min(maxCredits,credits+retryCost);
      stats.cancelled++;
      return first;
    }
    stats.attempts++;
    void first.body?.cancel().catch(()=>undefined);
    try {
      // Identical body, revision, authority and receipt. Never regenerate
      // a command or recurse into this wrapper on the second request.
      const second = await globalThis.fetch(input,init);
      if (await verdict(second) === "success") stats.responses++;
      else stats.unavailable++;
      return second;
    } catch (error) {
      stats.unavailable++;
      throw error;
    }
  };
  function report(): RecoveryReport {
    return {since, read:{...read}, write:{...write}, available:Math.floor(credits/retryCost), ceiling:maxCredits/retryCost};
  }
  return {transport,report};
}

// Separate Next route modules can share the same server isolate. The
// counters are ephemeral, never persisted or used to grant access.
const runtime = globalThis as typeof globalThis & {fabric1DocumentRecovery?: ReturnType<typeof createRecovery>};
export const recovery = runtime.fabric1DocumentRecovery ??= createRecovery();
