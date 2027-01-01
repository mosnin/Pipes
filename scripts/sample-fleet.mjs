// Deterministic cases for the independent set-partition check.
import { readFileSync } from "node:fs";
import { planFleet } from "../integrations/fabric1/fleet.mjs";
const { assignments: book } = JSON.parse(readFileSync("integrations/fabric1/catalog.json", "utf8"));
const sample = JSON.parse(readFileSync("docs/product/fleet-plan.json", "utf8"));
let count = 0;
function emit(q) {
  const { source, format, ...result } = planFleet(book, q);
  if (!source) throw new Error("bad sample " + count);
  console.log(JSON.stringify({ id: ++count, q, result }));
}

for (let roles = 1; roles <= 8; roles++) for (let reads = 0; reads <= 3; reads++)
  for (const priority of ["access","bytes"])
    emit({ ...sample, priority, limits: { ...sample.limits, roles, reads } });

const inspections = ["check-timing","choose-readings","simulate-events","test-schedules","plan-measurements","size-a-system"];
const grants = ["check-stability","verify-handoffs","check-project-limits","check-an-assignment"];
const task = (k, skill, mode = "read", zone = "a") => ({ id: "job" + k, skills: [skill], mode, zone });
function send(jobs, apart, limits, priority) {
  emit({ format: "fabric1.fleet.v1", jobs, apart, limits, priority });
}

// All ordered 4-job panels over five actual procedures, at two access caps.
for (let code = 0; code < 625; code++) {
  const jobs = Array.from({ length: 4 }, (_,i) => task(i, inspections[Math.floor(code / 5 ** i) % 5]));
  for (const reads of [0,1]) send(jobs, [], { roles: 2, perRole: 3, reads, bytes: 12000 }, "access");
}

let state = 87;
function next(n) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return Math.floor(state / 4294967296 * n);
}
for (let i = 0; i < 1600; i++) {
  const n = 2 + next(7);
  const jobs = Array.from({ length: n }, (_,k) => {
    const mixed = i % 3 === 0 && !next(2);
    const options = mixed ? grants : inspections;
    const job = task(k, options[next(options.length)], mixed && next(2) ? "task" : "read", next(9) ? "a" : "b");
    if (!mixed && next(6) === 0) job.skills = [...new Set([...job.skills, inspections[next(inspections.length)]])];
    return job;
  });
  const apart = [];
  for (let j = 0; j < n; j++) for (let k = 0; k < j; k++) if (next(6) === 0)
    apart.push([jobs[j].id, jobs[k].id]);
  send(jobs, apart, { roles: 1 + next(n), reads: next(5), perRole: 1 + next(5),
    bytes: [7000,9000,12000,15000,25000][next(5)] }, next(2) ? "access" : "bytes");
}
