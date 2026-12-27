import { config, perform, type Packet, type Receipt } from "./perform";
import { connect, integer, object, readJson, Stop, type Call, type Data, type Env, type Net } from "./transport";
import { linePlan } from "../../src/domain/cloud/plan";
import { screen, MODEL_VERSION } from "../../src/domain/cloud/evaluation";

const response = (data: unknown, status = 200, extra?: Record<string, string>) => Response.json(data, {
  status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra }
});
const selection=(env:Env)=>env.TURN_MODE?{turn:true}:env.OBSERVATIONS?{measurement:true}:{};
const isProject = (v: unknown): v is string => typeof v === "string" && /^prj_[0-9a-f]{32}$/.test(v);
const error = (e: unknown) => e instanceof Stop ? e : new Stop("upstream_unavailable", 503);
const problem = (e: Stop) => ({ error: e.code, ...(e.retry ? { retryAfter: e.retry } : {}) });

function authorized(request: Request, env: Env) {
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

function validate(work: unknown, role: string): work is Packet {
  return object(work) && work.effect === "read" && !("runId" in work) && work.role === role &&
    typeof work.taskId === "string" && /^[a-zA-Z][\w-]{0,47}$/.test(work.taskId) && (work.voteLimit === undefined || ((work.voteLimit === 3 || work.voteLimit === 5) && Array.isArray(work.routes))) &&
    integer(work.attempt, 1, 3 + (typeof work.voteLimit === "number" ? work.voteLimit : 1)) &&
    integer(work.until, Date.now() + 5000, Date.now() + 190000) && integer(work.costLimitMicros, 0, 1e12) &&
    (work.routes === undefined || (Array.isArray(work.routes) && work.routes.length >= 2 && work.routes.length <= 8 &&
      new Set(work.routes).size === work.routes.length && work.routes.every((r) => typeof r === "string" && /^[a-zA-Z][\w-]{0,47}$/.test(r)))) &&
    typeof work.instructions === "string" && Array.isArray(work.skills) && work.skills.length <= 8 &&
    work.skills.every((v) => typeof v === "string" && /^[a-z0-9_-]{1,96}$/.test(v));
}

// Share only requested procedures for one dispatch. Never retain project inputs or bearer tokens between requests.
function procedures(call: Call) {
  const cache = new Map<string, Promise<Data>>();
  return async (name: string) => {
    if (!cache.has(name)) {
      if (cache.size >= 18) throw new Stop("procedure_budget");
      cache.set(name, call("get_skill", { name }));
    }
    const item = await cache.get(name);
    if (item?.name !== name || typeof item.instructions !== "string") throw new Stop("skill_unavailable");
    return { name, version: item.version, instructions: item.instructions };
  };
}

async function report(call: Call, payload: Data) {
  try { return await call("work_project", payload); }
  catch (e) {
    if (error(e).status < 500) throw e;
    // Only repeat this exact receipt. A failed POST may have committed at the server.
    return call("work_project", payload);
  }
}

async function dispatch(env: Env, send: Net, call: Call, project: string, key: string, n: number, load = procedures(call)) {
  const { role } = config(env);
  const slots = Array.from({ length: n }, async (_, slot) => {
    const id = "cf:" + key + ":" + slot;
    try {
      const claim = await call("work_project", { project, key: id + ":claim", op: "claim", role, leaseSeconds: 180, readOnly: true, ...selection(env) });
      if (claim.projectId !== project) throw new Stop("invalid_claim");
      if (claim.replayed === true) return { status: "duplicate" };
      if (claim.state !== "running" || !claim.work) return { status: "idle" };
      const work = claim.work;
      if (claim.replayed !== false || !validate(work, role)) throw new Stop("invalid_claim");
      const { taskId, attempt } = work;
      const execution = project + "." + taskId + "." + attempt;
      let receipt: Receipt;
      try {
        const skills = work.measurement || env.OBSERVATIONS || work.turn || env.TURN_MODE ? [] : await Promise.all([...new Set(work.skills)].map(load));
        receipt = await perform(env, send, work, skills, execution);
      } catch {
        receipt = { success: false, costMicros: 0, result: "Could not load required procedures. Check skill names and grants." };
      }
      const info = { taskId, attempt, costMicros: receipt.costMicros };
      try {
        const ack = await report(call, { project, key: id + ":report", op: "report", taskId, attempt, ...receipt });
        if(work.measurement && receipt.success && ack.projectId===project && ack.state==="failed" &&
            object(ack.change) && ack.change.taskId===taskId && ack.change.attempt===attempt && ack.change.type==="failed")
          return {...info,status:"outside"};
        if (ack.projectId !== project || !object(ack.change) || ack.change.taskId !== taskId || ack.change.attempt !== attempt ||
          !(receipt.success ? ack.change.type === "completed" || (work.voteLimit &&
            (ack.change.type === "vote_recorded" || ack.change.type === "no_majority")) : ack.change.type === "failed")) {
          throw new Stop("unverified_receipt");
        }
        if (ack.change.type === "vote_recorded" || ack.change.type === "no_majority") return { ...info, status: ack.change.type };
        return { ...info, status: receipt.success ? "reported" : "unsuccessful" };
      } catch (e) { return { ...info, status: "receipt_pending", ...problem(error(e)) }; }
    } catch (e) { return { status: "deferred", ...problem(error(e)) }; }
  });
  const items = await Promise.all(slots);
  const delay = Math.max(0, ...items.map((r) => "retryAfter" in r && r.retryAfter || 0));
  const failed = items.some((r) => r.status === "deferred" || r.status === "receipt_pending");
  return { items, failed, delay };
}

// A fixed workload exercises the actual scheduler without any connection to a workspace or model.
function example() {
  const seed = 20261226;
  const results = [1, 2, 4].map((parallelism) => {
    const plan = linePlan({ name: "Release review", goal: "Cross-check test evidence",
      steps: "Read tests + Review latency + Check rollback -> Compare evidence -> approve: Release",
      policy: { parallelism, deadlineMs: 500000 } });
    const { samples, passed, interval, p95Ms, meanCostMicros } = screen(plan, seed, 48);
    return { parallelism, samples, passed, interval, p95Ms, meanCostMicros };
  });
  return response({ simulated: true, model: MODEL_VERSION, seed, results }, 200, { "cache-control": "public, max-age=3600" });
}

// One read-only identity may have many outstanding answers waiting on other
// workers. Follow at most two continuation pages, without spending claim slots.
async function available(call: Call, filters: Data) {
  let queue = await call("project_queue", filters);
  for (let page = 1; page < 3 && Array.isArray(queue.ready) && !queue.ready.length &&
    Array.isArray(queue.due) && !queue.due.length && queue.more === true && typeof queue.cursor === "string" &&
    queue.cursor.length && queue.cursor.length <= 4096; page++) {
    queue = await call("project_queue", { ...filters, cursor: queue.cursor });
  }
  return queue;
}

export async function handle(request: Request, env: Env, send: Net = (req) => fetch(req)): Promise<Response> {
  try {
    const url = new URL(request.url);
    const route = request.method + " " + url.pathname;
    if (url.search) throw new Stop("invalid_request", 400);
    if (route === "GET /health") return response({ ok: true });
    if (route === "GET /v1/example") return example();
    if (route !== "GET /v1/queue" && route !== "POST /v1/dispatch") throw new Stop("not_found", 404);
    authorized(request, env);
    const { role, parallel } = config(env);
    if (route === "GET /v1/queue") {
      const call = await connect(env, send);
      const queue = await available(call, { role, readOnly: true, ...selection(env), limit: 12 });
      if (!Array.isArray(queue.ready) || !Array.isArray(queue.due)) throw new Stop("invalid_queue");
      const ready = queue.ready.filter(object).map((r) => r.id).filter(isProject);
      return response({ ready, due: queue.due.filter(isProject), more: queue.more === true });
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new Stop("expected_json", 415);
    const body = await readJson(request, 4096);
    const { project, key, count = parallel, op = "work" } = body;
    if (!isProject(project) || typeof key !== "string" || !/^[\w.-]{1,80}$/.test(key) || !integer(count, 1, parallel) ||
      (op !== "work" && op !== "sync") || Object.keys(body).some((k) => !["project", "key", "count", "op"].includes(k))) {
      throw new Stop("invalid_dispatch", 400);
    }
    const call = await connect(env, send);
    if (op === "sync") {
      const ack = await call("work_project", { project, key: "cf:" + key + ":sync", op });
      if (ack.projectId !== project) throw new Stop("invalid_response");
      return response({ project, synced: true });
    }
    const { items, failed, delay } = await dispatch(env, send, call, project, key, count);
    return response({ project, items }, failed ? 207 : 200, delay ? { "retry-after": String(delay) } : {});
  } catch (e) {
    const failure = error(e);
    return response(problem(failure), failure.status, failure.retry ? { "retry-after": String(failure.retry) } : {});
  }
}

// Enable only on an operator-owned deployment. Each trigger performs one bounded wave, never a polling loop.
export async function tick(timestamp: number, env: Env, send: Net = (req) => fetch(req)) {
  if (env.ALLOW_AUTONOMOUS_READS !== "true") return { disabled: true };
  if (!integer(timestamp, 1, Number.MAX_SAFE_INTEGER)) throw new Stop("invalid_time");
  const { role, parallel } = config(env);
  const call = await connect(env, send);
  const find = () => available(call, { role, readOnly: true, ...selection(env), limit: Math.max(parallel, 2) });
  let queue = await find();
  const due = Array.isArray(queue.due) ? queue.due.filter(isProject).slice(0, 2) : [];
  const key = "tick." + timestamp;
  for (const project of due) await call("work_project", { op: "sync", project, key: key + ".sync" });
  if (due.length) queue = await find();
  if (!Array.isArray(queue.ready)) throw new Stop("invalid_queue");
  const ready = [...new Set(queue.ready.filter(object).map((r) => r.id).filter(isProject))].slice(0, parallel);
  const load = procedures(call);
  const waves = await Promise.all(ready.map((project, i) =>
    dispatch(env, send, call, project, key, Math.floor(parallel / ready.length) + Number(i < parallel % ready.length), load)));
  const results = waves.flatMap((w) => w.items);
  const count = (state: string) => results.filter((r) => r.status === state).length;
  return { synced: due.length, projects: ready.length, slots: results.length, reported: count("reported"),
    votes: count("vote_recorded"), splits: count("no_majority"), ...(count("outside") ? {outside:count("outside")}:{}),
    unsuccessful: count("unsuccessful"), deferred: count("deferred"), pending: count("receipt_pending"),
    retryAfter: Math.max(0, ...waves.map((w) => w.delay)) };
}

const worker = {
  fetch: (request: Request, env: Env) => handle(request, env),
  async scheduled(event: { scheduledTime: number }, env: Env) {
    try {
      // Only volume and delivery health belong in the edge log. The private journal owns task details.
      const stats = await tick(event.scheduledTime, env);
      if (!stats.disabled) console.info(JSON.stringify(stats));
    } catch (e) { throw new Error(error(e).code); }
  }
};
export default worker;
