// Portable Web APIs only, shared by Workers and the reference Node runner.
export type Net = (request: Request) => Promise<Response>;
export type Binding = { fetch: Net };
export type Env = {
  DISPATCH_SECRET?: string; FABRIC_MCP_URL?: string; FABRIC_WORKER_TOKEN?: string; FABRIC_MANDATE_ID?: string; FLEET_ROLE?: string;
  TURN_MODE?:string;
  TURN_INPUTS?:{get:(key:string)=>Promise<{version:string;size:number;text:()=>Promise<string>}|null>};
  ALLOW_AUTONOMOUS_READS?: string; MAX_PARALLEL?: string; MAX_TASK_MICROS?: string; PERFORMER?: Binding; OBSERVATIONS?: Binding; CREDENTIALS?: Binding;
  OPENAI_API_KEY?: string; OPENAI_MODEL?: string; INPUT_MICROS_PER_MILLION?: string; OUTPUT_MICROS_PER_MILLION?: string;
  MAX_INPUT_BYTES?: string; MAX_OUTPUT_TOKENS?: string;
};
export type Data = Record<string, unknown>;
export const object = (item: unknown): item is Data => !!item && typeof item === "object" && !Array.isArray(item);
export const bytes = (value: string) => new TextEncoder().encode(value).byteLength;
export const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export class Stop extends Error {
  constructor(readonly code: string, readonly status: number = 502, readonly retry?: number) { super(code); }
}

export function bounded(raw: string | undefined, fallback: number, min: number, max: number) {
  const n = raw === undefined ? fallback : Number(raw);
  if (!integer(n, min, max)) throw new Stop("invalid_configuration", 503);
  return n;
}

export async function readJson(input: Response | Request, max: number, parse:(raw:string)=>unknown=JSON.parse): Promise<Data> {
  if (!input.body) throw new Stop("empty_message", 400);
  if (Number(input.headers.get("content-length") ?? 0) > max) throw new Stop("message_too_large", 413);
  const reader = input.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new Stop("message_too_large", 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    const result = parse(raw + decoder.decode());
    if (object(result)) return result;
  } catch (e) {
    if (e instanceof Stop) throw e;
  } finally { reader.releaseLock(); }
  throw new Stop("invalid_message", 400);
}

/** Operator provisioned. Task input, redirect responses and request headers cannot change the destination. */
export function authorized(request: Request, env: Env) {
  const secret = env.DISPATCH_SECRET;
  if (!secret || !/^[!-~]{32,256}$/.test(secret) || secret === env.FABRIC_WORKER_TOKEN || secret === env.OPENAI_API_KEY) {
    throw new Stop("unconfigured", 503);
  }
  const header = request.headers.get("authorization") ?? "";
  const expected = "Bearer " + secret;
  let mismatch = expected.length ^ header.length;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  if (mismatch) throw new Stop("authentication_required", 401);
}

export function target(env: Env, profile:"worker"|"screen"="worker") {
  let url: URL;
  try { url = new URL(env.FABRIC_MCP_URL ?? ""); } catch { throw new Stop("unconfigured", 503); }
  const direct = url.pathname === "/api/mcp";
  const managed = (url.hostname === "admetos.si" && /^\/mcp\/[a-z0-9][a-z0-9-]{0,79}$/.test(url.pathname)) ||
    (url.hostname === "mcp.admetos.org" && /^\/[a-z0-9][a-z0-9-]{0,79}$/.test(url.pathname));
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || (!direct && !managed)) {
    throw new Stop("invalid_configuration", 503);
  }
  if (direct) url.searchParams.set("profile", profile);
  return { url, managed };
}

export type ToolName = "work_project" | "project_queue" | "get_skill";
export type Call = (name: ToolName, args: Data) => Promise<Data>;

export async function connect(env: Env, send: Net): Promise<Call> {
  return transport(env,send,"worker");
}

/** The screen binding can invoke only one named tool. */
export async function connectScreen(env: Env, send: Net) {
  const run=await transport(env,send,"screen");
  return (id:string,part:number)=>run("screen_sweep",{id,part});
}

async function transport(env:Env,send:Net,profile:"worker"|"screen"):Promise<(name:ToolName|"screen_sweep",args:Data)=>Promise<Data>> {
  const {url,managed,token,mandate}=await identity(env,profile);
  return session(send,profile,url,managed,token,mandate);
}

export async function identity(env:Env,profile:"worker"|"screen"="worker"){
  const { url, managed } = target(env,profile);
  let token = env.FABRIC_WORKER_TOKEN;
  let mandate = env.FABRIC_MANDATE_ID;
  if (env.CREDENTIALS) {
    const res = await env.CREDENTIALS.fetch(new Request("https://identity.internal/token", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000)
    }));
    if (!res.ok) throw new Stop("credential_unavailable", 503);
    const value = await readJson(res, 16_384);
    if (typeof value.access_token !== "string") throw new Stop("credential_unavailable", 503);
    token = value.access_token;
    if (value.mandate !== undefined) {
      if (typeof value.mandate !== "string" || (mandate !== undefined && value.mandate !== mandate)) throw new Stop("credential_unavailable", 503);
      mandate = value.mandate;
    }
  }
  if (!token || token.length < 16 || /\s/.test(token)) throw new Stop("unconfigured", 503);
  if (mandate !== undefined && (!managed || !/^mnd_[0-9a-z]{26}$/.test(mandate))) throw new Stop("invalid_configuration", 503);
  return {url,managed,token,mandate};
}

function session(send:Net,profile:"worker"|"screen",url:URL,managed:boolean,token:string,
  mandate?:string):(name:ToolName|"screen_sweep",args:Data)=>Promise<Data>{
  let seq = 0;
  return async (name, args) => {
    const id = ++seq;
    const params = managed ? { name: "admetos_call", arguments: { name: "pipes_" + name, arguments: args, ...(mandate ? { mandate } : {}) } } : { name, arguments: args };
    const body = JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params });
    const response = await send(new Request(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(profile==="screen"?45_000:12_000),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: "Bearer " + token }, body
    }));
    if (response.status === 429) {
      const delay = Number(response.headers.get("retry-after")) || 60;
      throw new Stop("backoff", 429, Math.max(1, Math.min(3600, Math.ceil(delay))));
    }
    if (!response.ok) throw new Stop(response.status === 401 || response.status === 403 ? "grant_denied" : "gateway_unavailable",
      response.status >= 500 ? 503 : 403);
    const rpc = await readJson(response, 256 * 1024);
    if (rpc.id !== id || rpc.jsonrpc !== "2.0" || rpc.error || !object(rpc.result)) throw new Stop("tool_refused", 409);
    if (rpc.result.isError) {
      const details = rpc.result.structuredContent;
      if (object(details) && details.code === "RATE_LIMITED") {
        throw new Stop("backoff", 429, integer(details.retryAfterSeconds, 1, 3600) ? details.retryAfterSeconds : 60);
      }
      throw new Stop("tool_refused", 409);
    }
    if (object(rpc.result.structuredContent)) return rpc.result.structuredContent;
    const block = Array.isArray(rpc.result.content) && rpc.result.content[0];
    if (object(block) && block.type === "text" && typeof block.text === "string") {
      const value: unknown = JSON.parse(block.text);
      if (object(value)) return value;
    }
    throw new Stop("invalid_response");
  };
}
