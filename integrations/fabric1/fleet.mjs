// A role is one reviewed MCP assignment for one principal. This solver
// never issues credentials, contacts a service, or infers membership.
import { assignment, canonical, limits } from "./assignment.mjs";

export const fleetLimits = Object.freeze({ jobs: 96, states: 4096, perRole: 8, reads: 24, bytes: 500000 });
const sourceFormat = "fabric1.fleet.v1";
const outputFormat = "fabric1.fleet-plan.v1";
const own = (o, keys) => o !== null && typeof o === "object" && !Array.isArray(o) &&
  Object.keys(o).every(k => keys.includes(k));
const integer = (v, low, high) => Number.isSafeInteger(v) && v >= low && v <= high;
const slug = v => typeof v === "string" && /^[a-z][a-z0-9_-]{0,47}$/.test(v);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sorted = xs => [...new Set(xs)].sort();
const pair = (a, b) => a < b ? a + ":" + b : b + ":" + a;
const invalid = (reason, job) => ({ status: "invalid", reason, ...(job ? { job } : {}) });
const zero = { extra: 0, bytes: 0, peak: 0 };

function prepare(book, input) {
  if (!own(input, ["format","jobs","apart","limits","priority"]) || input.format !== sourceFormat ||
      !Array.isArray(input.jobs) || !integer(input.jobs.length, 1, fleetLimits.jobs)) return invalid("check_jobs");
  const { limits: prefs = {}, priority = "access", apart: links = [] } = input;
  const { jobs, states, perRole, reads, bytes } = fleetLimits;
  if (!own(prefs, ["roles","perRole","reads","bytes"]) || !["access","bytes"].includes(priority))
    return invalid("check_limits");
  const budget = { roles: input.jobs.length, perRole: 4, reads: 0, bytes, ...prefs };
  if (!integer(budget.roles, 1, jobs) || !integer(budget.perRole, 1, perRole) ||
      !integer(budget.reads, 0, reads) || !integer(budget.bytes, 1, bytes)) return invalid("check_limits");
  const ids = new Set(), entries = [];
  for (const job of input.jobs) {
    if (!own(job, ["id","zone","mode","skills"]) || !slug(job.id) ||
        ids.has(job.id) || (job.zone !== undefined && !slug(job.zone))) return invalid("check_ids");
    const plan = assignment(book, { mode: job.mode, skills: job.skills });
    if (plan.error) return invalid(plan.error, job.id);
    const item = { id: job.id, zone: job.zone ?? "default", mode: plan.mode, skills: plan.skills };
    entries.push({ item, plan, tools: new Set(plan.mcpTools), authority: canonical([plan.capabilities,plan.changes]) });
    ids.add(job.id);
  }
  if (!Array.isArray(links) || links.length > ids.size * (ids.size - 1) / 2) return invalid("check_separation");
  const apart = new Set();
  for (const rule of links) {
    if (!Array.isArray(rule) || rule.length !== 2 || !rule.every(id => ids.has(id)) ||
        rule[0] === rule[1] || apart.has(pair(...rule))) return invalid("check_separation");
    apart.add(pair(...rule));
  }
  entries.sort((a,b) => compare(a.item.id, b.item.id));
  const source = { format: sourceFormat, jobs: entries.map(row => row.item),
    apart: [...apart].sort().map(key => key.split(":")), limits: budget, priority };
  return { entries, apart, budget, source, states, book, priority };
}

// Feasibility is hereditary. Every feasible group restricts to feasible
// pairs. Conversely a clique can still fail a budget when taken together.
function inspect(config, rows) {
  const { book, apart, budget } = config;
  if (rows.length > budget.perRole) return { reason: "job_count" };
  const first = rows[0];
  if (!rows.every(r => r.item.zone === first.item.zone)) return { reason: "different_zones" };
  if (!rows.every(r => r.plan.mode === first.plan.mode)) return { reason: "different_modes" };
  for (let i = 0; i < rows.length; i++) for (let j = 0; j < i; j++)
    if (apart.has(pair(rows[i].item.id, rows[j].item.id))) return { reason: "separate" };
  if (!rows.every(r => r.authority === first.authority)) return { reason: "different_authority" };
  const skills = sorted(rows.flatMap(r => r.plan.skills));
  if (skills.length > limits.skills) return { reason: "skill_count" };
  const tools = sorted(rows.flatMap(r => r.plan.mcpTools));
  if (tools.length > limits.tools) return { reason: "tool_count" };
  const bytes = 1 + tools.reduce((n, name) => n + book.tools[name].bytes + 1, 0);
  if (bytes > budget.bytes) return { reason: "bytes", needed: bytes };
  let extra = 0, needed = 0;
  for (const row of rows) {
    const added = tools.length - row.tools.size;
    needed = Math.max(needed, added);
    extra += added;
  }
  if (needed > budget.reads) return { reason: "reads", needed };
  return { bytes, extra, tools, skills };
}

function expand(config, rows) {
  const group = inspect(config, rows);
  if (group.reason) return group;
  const plan = assignment(config.book, { mode: rows[0].plan.mode, skills: group.skills });
  if (plan.error || plan.descriptorBytes !== group.bytes || canonical(plan.mcpTools) !== canonical(group.tools) ||
      canonical([plan.capabilities, plan.changes]) !== rows[0].authority)
    throw new Error("assignment_mismatch");
  const jobs = rows.map(row => ({ id: row.item.id, added: group.tools.filter(k => !row.tools.has(k)) }));
  if (jobs.some(job => job.added.some(k => config.book.tools[k].effect !== "read")))
    throw new Error("assignment_mismatch");
  return { zone: rows[0].item.zone, jobs, assignment: plan };
}

export function readFleet(book, input) {
  const config = prepare(book, input);
  return config.status ? config : config.source;
}

export function examineRole(book, source, ids) {
  const c = prepare(book, source);
  if (c.status) return c;
  if (!Array.isArray(ids) || !ids.length || ids.length > fleetLimits.jobs) return invalid("check_ids");
  const rows = c.entries.filter(r => ids.includes(r.item.id));
  if (rows.length !== ids.length) return invalid("check_ids");
  return expand(c, rows);
}

function components(c) {
  const pending = new Set(c.entries), groups = [];
  while (pending.size) {
    const group = [pending.values().next().value];
    pending.delete(group[0]);
    for (const a of group) {
      for (const b of pending) if (!inspect(c, [a,b]).reason) {
        group.push(b);
        pending.delete(b);
      }
    }
    groups.push(group.sort((a,b) => compare(a.item.id, b.item.id)));
  }
  return groups;
}

// For each exact count keep the least exposure or transfer, breaking ties
// by the other quantity and then peak bytes. Totals add and peaks take max.
function better(access, extra, bytes, peak, prior) {
  if (!prior) return true;
  if (access && extra !== prior.extra) return extra < prior.extra;
  if (bytes !== prior.bytes) return bytes < prior.bytes;
  if (extra !== prior.extra) return extra < prior.extra;
  return peak < prior.peak;
}

// Two jobs are interchangeable exactly for the purposes of this
// reduction when their requirements and forbidden neighbors coincide.
// In particular an explicit pair never falls in the same class.
// A subset is represented by its multiplicity in each class.
function axesFor(c, rows) {
  const groups = new Map();
  for (const row of rows) {
    const forbidden = rows.filter(t => c.apart.has(pair(row.item.id,t.item.id))).map(t => t.item.id);
    const key = canonical([row.item.zone,row.item.mode,row.item.skills,forbidden]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  const axes = [...groups.values()];
  let size = 1;
  for (const axis of axes) {
    size *= axis.length + 1;
    if (size > c.states) return { axes, rows, size: c.states + 1 };
  }
  return { axes, rows, size };
}

function digits(axes, index) {
  const amounts = new Uint8Array(axes.length);
  let support = 0, count = 0;
  for (let k = 0; k < axes.length; k++) {
    const radix = axes[k].length + 1;
    const n = index % radix;
    amounts[k] = n;
    count += n;
    if (n) support |= 1 << k;
    index = Math.floor(index / radix);
  }
  return { amounts, support, count };
}

function representatives(axes, amounts, used) {
  const members = [];
  for (let k = 0; k < axes.length; k++) {
    if (!amounts[k]) continue;
    const offset = used?.[k] ?? 0;
    members.push(...axes[k].slice(offset,offset + amounts[k]));
    if (used) used[k] += amounts[k];
  }
  return members.sort((a,b) => compare(a.item.id,b.item.id));
}

// Anchor each step at the first remaining class. In mixed radix, a
// feasible subvector can be subtracted directly from the state index,
// without borrow. Reconstruct distinct job IDs only for selected groups.
function solveComponent(c, { axes, size }) {
  const anchored = axes.map(() => []), dp = new Array(size), witness = [[]];
  const access = c.priority === "access";
  let feasible = 0;
  dp[0] = [zero];
  for (let state = 1; state < size; state++) {
    const { amounts, support, count } = digits(axes,state);
    const anchor = 31 - Math.clz32(support & -support);
    const candidates = anchored[anchor];
    if (count <= c.budget.perRole) {
      const group = inspect(c, representatives(axes, amounts));
      if (!group.reason) {
        feasible++;
        const repeat = [];
        for (let i = 0; i < axes.length; i++) if (amounts[i] > 1) repeat.push(i);
        candidates.push({ amounts, support, repeat, state, extra: group.extra, bytes: group.bytes });
      }
    }
    const choices = [];
    groups: for (let k = candidates.length - 1; k >= 0; k--) {
      const group = candidates[k];
      if (group.support & ~support) continue;
      for (const i of group.repeat) if (group.amounts[i] > amounts[i]) continue groups;
      const rest = dp[state - group.state];
      for (let n = 0; n < rest.length; n++) {
        const prior = rest[n];
        if (!prior) continue;
        const extra = prior.extra + group.extra;
        const bytes = prior.bytes + group.bytes;
        const peak = Math.max(prior.peak, group.bytes);
        if (better(access, extra, bytes, peak, choices[n+1]))
          choices[n+1] = { extra, bytes, peak, selected: group.amounts, prior };
      }
    }
    dp[state] = choices;
    const need = choices.findIndex(Boolean);
    if (need < 1) throw new Error("singleton_missing");
    if (!witness[need] || count < witness[need].length)
      witness[need] = representatives(axes,amounts).map(r => r.item.id);
  }
  const options = dp[size - 1].map((answer, roles) => {
    const groups = [], used = new Uint8Array(axes.length);
    for (let p = answer; p.selected; p = p.prior) groups.push(representatives(axes, p.selected, used));
    if (axes.some((rows,i) => rows.length !== used[i])) throw new Error("role_coverage");
    return { roles, extra: answer.extra, bytes: answer.bytes, peak: answer.peak, groups };
  }).filter(Boolean);
  return { options, witness, examined: size - 1, feasible };
}

// The product of independent partitions would enumerate a large number
// of equivalent schedules. Combine count-indexed costs and evidence only.
function combine(c, parts) {
  const access = c.priority === "access";
  let options = [{ roles: 0, ...zero, groups: [] }], witness = [[]];
  for (const part of parts) {
    const next = [], failures = [];
    for (const a of options) for (const b of part.options) {
      const roles = a.roles + b.roles, extra = a.extra + b.extra, bytes = a.bytes + b.bytes;
      const peak = Math.max(a.peak, b.peak);
      if (better(access, extra, bytes, peak, next[roles]))
        next[roles] = { roles, extra, bytes, peak, groups: a.groups.concat(b.groups) };
    }
    // Fewest jobs forcing each minimum count. An obstruction may involve
    // jobs from more than one component.
    for (const [i,a] of witness.entries()) if (a)
      for (const [j,b] of part.witness.entries()) if (b) {
        const prior = failures[i+j];
        if (!prior || a.length + b.length < prior.length) failures[i+j] = a.concat(b);
      }
    options = next.filter(Boolean);
    witness = failures;
  }
  return { options, witness };
}

const metrics = ({ roles, extra, bytes, peak }) => ({ roles, extra, bytes, peak });

export function planFleet(book, input) {
  const c = prepare(book, input);
  if (c.status) return c;
  const { entries, source, budget, priority } = c;
  const base = { format: outputFormat, source, external_action_authorized: false };
  const solo = entries.find(row => row.plan.descriptorBytes > budget.bytes);
  if (solo) return { ...base, status: "blocked", reason: "bytes",
    needed: solo.plan.descriptorBytes, obstruction: [solo.item.id] };
  const blocks = components(c).map(rows => axesFor(c,rows));
  const large = blocks.find(group => group.size > c.states);
  if (large) return { ...base, status: "bounded", reason: "component",
    component: large.rows.map(r => r.item.id), classes: large.axes.length, limit: c.states };
  const parts = blocks.map(rows => solveComponent(c, rows));
  const { options, witness } = combine(c, parts);
  const minimum = options[0].roles;
  const report = {
    ...base, minimum, options: options.map(metrics), components: blocks.map(group => group.rows.length), classes: blocks.map(group => group.axes.length),
    examined: parts.reduce((n,p) => n + p.examined, 0), feasible: parts.reduce((n,p) => n + p.feasible, 0),
    individualBytes: entries.reduce((n,r) => n + r.plan.descriptorBytes, 0)
  };
  if (minimum > budget.roles) {
    // Removing a job can reduce the required number of roles by at most
    // one. Thus the smallest witness for a breach needs exactly cap + 1.
    return { ...report, status: "blocked", reason: "roles",
      obstruction: witness[budget.roles + 1].slice().sort() };
  }
  let best;
  for (const item of options) {
    if (item.roles <= budget.roles && better(priority === "access", item.extra, item.bytes, item.peak, best))
      best = item;
  }
  const roles = best.groups.map(rows => expand(c, rows)).sort((a,b) => compare(a.jobs[0].id, b.jobs[0].id));
  return { ...report, status: "ready", selected: metrics(best), roles };
}

// Review against an independent local book. When a request is already
// open the caller supplies it too so a valid plan for another job fails.
export function checkFleet(book, saved, request) {
  if (!saved || saved.format !== outputFormat || saved.status !== "ready") return;
  try {
    const fresh = planFleet(book, request === undefined ? saved.source : request);
    if (fresh.status === "ready" && canonical(fresh) === canonical(saved)) return fresh;
  } catch { /* Malformed or excessively deep input. */ }
}
