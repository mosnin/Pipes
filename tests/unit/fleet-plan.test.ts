// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { GET } from "@/app/api/skills/route";
import { assignment, review, type AssignmentBook } from "../../integrations/fabric1/assignment.mjs";
import { checkFleet, examineRole, fleetLimits, planFleet, readFleet, type FleetRequest, type Ready } from "../../integrations/fabric1/fleet.mjs";
import catalog from "../../integrations/fabric1/catalog.json";
import example from "../../docs/product/fleet-plan.json";

const book = catalog.assignments as AssignmentBook;
const exampleQ = example as FleetRequest;
const query = (limits = {}, rest = {}) => ({ ...structuredClone(exampleQ), limits: { ...example.limits, ...limits }, ...rest });
const read = (id: string, skill = "simulate-events", zone = "first") => ({ id, mode: "read" as const, skills:[skill], zone });
const mine = (jobs: ReturnType<typeof read>[]) => ({format: example.format, jobs});
function requirePlan(input: unknown = query()) {
  const r = planFleet(book,input);
  if (r.status !== "ready") throw Error(r.status);
  return r;
}

it("minimizes excess reads before bytes or reverses that priority without changing any allowed write", () => {
  const plan = requirePlan();
  expect(plan).toMatchObject({
    format:"fabric1.fleet-plan.v1", external_action_authorized:false, minimum:5, individualBytes:39735,
    selected:{roles:6,extra:2,bytes:27177,peak:9122}, options:[
      {roles:5,extra:4,bytes:27176,peak:9122}, {roles:6,extra:2,bytes:27177,peak:9122},
      {roles:7,extra:1,bytes:32947,peak:9122}, {roles:8,extra:0,bytes:39735,peak:9122}]
  });
  expect(requirePlan(query({}, {priority:"bytes"})).selected).toEqual(plan.options[0]);
  expect(requirePlan(query({roles:8})).selected).toEqual(plan.options[3]);
  expect([...plan.components].sort()).toEqual([1,1,2,4]);
  expect(plan.roles.flatMap(r => r.jobs.map(j => j.id)).sort()).toEqual(example.jobs.map(j => j.id).sort());
  for (const role of plan.roles) {
    expect(review(book, role.assignment)).toEqual(role.assignment);
    expect(examineRole(book, query(), role.jobs.map(j => j.id))).toEqual(role);
    for (const job of role.jobs) {
      const {mode,skills,zone} = plan.source.jobs.find(j => j.id === job.id)!;
      const base = assignment(book,{mode,skills});
      if ("error" in base) throw Error(base.error);
      expect(role.zone).toBe(zone);
      expect(base.changes).toEqual(role.assignment.changes);
      expect(base.capabilities).toEqual(role.assignment.capabilities);
      expect([...base.mcpTools,...job.added].sort()).toEqual(role.assignment.mcpTools);
      expect(job.added.every(t => book.tools[t].effect === "read")).toBe(true);
    }
  }
});

it("canonicalizes unordered requests and validates the entire plan against a local book and the intended request", () => {
  const plan = requirePlan();
  const request = query();
  request.apart[0].reverse();
  request.jobs.reverse();
  expect(checkFleet(book,plan,request)).toEqual(plan);
  expect(readFleet(book,request)).toEqual(plan.source);
  expect(checkFleet(book,plan,query({roles:7}))).toBeUndefined();
  expect(checkFleet(book,{...plan,unexpected:true})).toBeUndefined();
  const changes: ((plan: Ready) => void)[] = [
    p => p.roles[0].jobs.push(p.roles[1].jobs[0]), p => p.source.limits.reads++,
    p => p.roles[2].assignment.mcpTools.push("save_assembly"), p => p.roles.pop(),
    p => p.roles[2].assignment.capabilities.push("systems:write"), p => p.options[0].peak--,
    p => p.roles[2].assignment.contracts[0] = "", p => p.roles[2].assignment.procedures[0] = "",
    p => p.roles[2].jobs[0].added.push("save_assembly"), p => p.roles[0].zone = "untrusted",
    p => p.selected.extra--, p => p.source.apart.pop(), p => p.roles.reverse()
  ];
  for (const modify of changes) {
    const copy = structuredClone(plan);
    modify(copy);
    expect(checkFleet(book,copy,query())).toBeUndefined();
  }
  const stale = structuredClone(book);
  stale.skills["check-timing"].proof += "!";
  expect(checkFleet(stale,plan)).toBeUndefined();
  expect(checkFleet(book,{...plan,external_action_authorized:true})).toBeUndefined();
  expect(checkFleet(book,planFleet(book,query({roles:1})))).toBeUndefined();
});

it("finds the smallest conflicting subset across independent components and prices a single oversized job", () => {
  const small = query({reads:0});
  const fail = planFleet(book,small);
  if (fail.status !== "blocked" || fail.reason !== "roles") throw Error();
  expect(fail.minimum).toBe(8);
  expect(fail.obstruction).toHaveLength(7);
  for (const id of [undefined,...fail.obstruction]) {
    const ids = fail.obstruction.filter(k => k !== id);
    const subset = {...small,jobs:small.jobs.filter(j => ids.includes(j.id)),apart:small.apart.filter(p => p.every(k => ids.includes(k)))};
    expect(planFleet(book,subset).status).toBe(id ? "ready" : "blocked");
  }
  const limited = planFleet(book, query({bytes:1}));
  if (limited.status !== "blocked" || limited.reason !== "bytes") throw Error();
  expect(limited.obstruction).toHaveLength(1);
  expect(examineRole(book,query({bytes:1}),limited.obstruction)).toEqual({reason:"bytes",needed:limited.needed});
});

it("requires the whole role to fit even when every pair is valid", () => {
  const tools = Object.fromEntries(["a","b","c"].map(t => [t,{effect:"read",needs:["systems:read"],bytes:8,proof:t}]));
  const skills = Object.fromEntries(Object.keys(tools).map(t => [t,{tools:[t],description:t,proof:t}]));
  const custom = {skills,tools} as AssignmentBook;
  const request = { ...mine(["a","b","c"].map(k => read(k,k))), limits:{roles:1,reads:1} };
  for (const pair of [["a","b"],["a","c"],["b","c"]])
    expect(examineRole(custom,request,pair)).toMatchObject({assignment:{descriptorBytes:19}});
  expect(examineRole(custom,request,["a","b","c"])).toEqual({reason:"reads",needed:2});
  expect(planFleet(custom,request)).toMatchObject({status:"blocked",minimum:2,obstruction:["a","b","c"]});
  expect(planFleet(custom,{...request,limits:{roles:1,reads:2,bytes:27}})).toMatchObject({status:"blocked",minimum:2});
  expect(planFleet(custom,{...request,limits:{roles:1,reads:2,bytes:28}})).toMatchObject({status:"ready",minimum:1});
});

it("enforces zones, modes, capability sets, changes and explicit separation independently", () => {
  const check = (input: unknown, reason:string, ids = ["a","b"]) =>
    expect(examineRole(book,input,ids)).toMatchObject({reason});
  check(query(),"separate",["plant","handoffs"]);
  check(query(),"different_modes",["dispatch","plant"]);
  check(query({perRole:1}),"job_count",["dispatch","safety"]);
  check(mine([read("a"),read("b",undefined,"second")]),"different_zones");
  check(mine([read("a")]),"check_ids",["a","a"]);
  const first={...read("a","check-stability"),mode:"task"};
  const second={...read("b","choose-readings"),mode:"task"};
  check({...mine([]),jobs:[first,second]},"different_authority");
  const local = structuredClone(book);
  local.skills["check-stability"].tools = ["save_assembly","simulate_assembly"];
  local.skills["choose-readings"].tools = ["simulate_assembly"];
  local.tools.simulate_assembly.needs = [...new Set([...local.tools.simulate_assembly.needs,...local.tools.save_assembly.needs])];
  expect(examineRole(local,{...mine([]),jobs:[first,second],limits:{reads:24}},["a","b"])).toEqual({reason:"different_authority"});
});

it("rejects unexpected fields, bad identifiers, unknown skills, bad limits and invalid pairs before searching", () => {
  const one=read("a");
  const q=mine([one,read("b")]);
  const cases: unknown[] = [null,[],{},mine([]),{...q,token:"ignored"},{...q,priority:"admin"},mine([one,one]),
    mine([read("a b")]),mine([read("b","absent")]),mine([read("a","report-a-step")]),
    mine([read("b",undefined,"___")]),mine([read("z".repeat(49))]),mine([{...one,skills:["check-timing","check-timing"]}]),
    {...q,jobs:[{...one,access:"admin"}]}, {...q,jobs:[{...one,mode:"modify"}]},
    ...[[["a","a"]],[["a","c"]],[["b","a"],["a","b"]],[["a"]],null].map(apart => ({...q,apart})),
    ...[null,{total:9},{roles:0},{roles:97},{roles:"2"},{reads:-1},{reads:25},{reads:NaN},
      {perRole:9},{perRole:0},{bytes:0},{bytes:500001},{bytes:1.1}].map(limits => ({...q,limits}))];
  for (const input of cases) {
    expect(readFleet(book,input)).toMatchObject({status:"invalid"});
    expect(planFleet(book,input)).toMatchObject({status:"invalid"});
  }
  expect(readFleet(book,q)).toMatchObject({limits:{roles:2,perRole:4,bytes:500000,reads:0},apart:[],priority:"access"});
});

it("solves 96 jobs without dropping a single separation rule and diagnoses a cap conflict by count", () => {
  const jobs=Array.from({length:96},(_,i) => read("j"+i));
  const request={...mine(jobs),limits:{perRole:8}};
  const plan=requirePlan(request);
  expect(plan).toMatchObject({components:[96],classes:[1],examined:96,minimum:12,selected:{extra:0,roles:12}});
  const rules=[["j3","j7"]];
  const separate=requirePlan({...request,apart:rules});
  expect(separate).toMatchObject({components:[96],classes:[3],examined:379,minimum:12,selected:{extra:0,roles:12}});
  expect(separate.roles.every(r => !rules[0].every(k => r.jobs.some(j => j.id === k)))).toBe(true);
  for (const r of [plan,separate]) {
    expect(r.roles.flatMap(group => group.jobs.map(j => j.id)).sort()).toEqual(jobs.map(j => j.id).sort());
    expect(checkFleet(book,r,{...r.source,jobs:[...r.source.jobs].reverse()})).toEqual(r);
  }
  const fail=planFleet(book,{...request,limits:{roles:11,perRole:8},apart:rules});
  if (fail.status!=="blocked" || fail.reason!=="roles") throw Error();
  expect(fail.obstruction).toHaveLength(89);
  expect(new Set(fail.obstruction).size).toBe(89);
  expect(planFleet(book,mine([...jobs,read("last")]))).toMatchObject({status:"invalid"});
});

it("solves repeated skills with different requirements as separate classes, retaining all permissions and members", () => {
  const jobs=Array.from({length:96},(_,i) => read("j"+i,i%2?"check-timing":"simulate-events"));
  const q={...mine(jobs),limits:{perRole:8,reads:1}};
  const plan=requirePlan(q);
  expect(plan).toMatchObject({components:[96],classes:[2],examined:2400,minimum:12,selected:{extra:0,roles:12}});
  for (const r of plan.roles) {
    expect(r.jobs).toHaveLength(8);
    expect(r.assignment.skills).toHaveLength(1);
    expect(examineRole(book,q,r.jobs.map(j => j.id))).toEqual(r);
  }
});

it("solves eight independent sets at the state limit and refuses the next state space without inventing a minimum", () => {
  const jobs=Array.from({length:fleetLimits.jobs},(_,i) => read("j"+i,undefined,"z"+Math.floor(i/12)));
  const links=(n:number) => Array.from({length:n},(_,i)=>["j"+i,"j"+(i+1)%n]);
  const apart=Array.from({length:8},(_,k)=>links(12).map(pair=>pair.map(name=>"j"+(12*k+Number(name.slice(1)))))).flat();
  const p = requirePlan({...mine(jobs),apart,limits:{perRole:8}});
  expect(p).toMatchObject({components:Array(8).fill(12),classes:Array(8).fill(12),examined:8*4095,minimum:16,selected:{extra:0,roles:16}});
  expect(p.roles.flatMap(r => r.jobs)).toHaveLength(96);
  const large=jobs.slice(0,13).map(j => ({...j,zone:"d"}));
  const r=planFleet(book,{...mine(large),apart:links(13)});
  expect(r).toMatchObject({status:"bounded",classes:13,limit:4096,reason:"component"});
  expect(r).not.toHaveProperty("minimum");
  expect(requirePlan({...mine(large),apart:links(13),limits:{perRole:1}}).minimum).toBe(13);
},30000);

it("plans, verifies and extracts only a reviewed assignment from an unpacked public kit without credentials", async () => {
  const dir = mkdtempSync(join(tmpdir(),"kit-fleet-"));
  try {
    const files = unzipSync(new Uint8Array(await GET(new Request("https://fabric1.si/api/skills?kit=agent")).arrayBuffer()));
    for (const name of ["client.mjs","assignment.mjs","fleet.mjs","catalog.json"])
      writeFileSync(join(dir,name),files["fabric1/"+name]);
    const run=(args:string[],input:unknown,expected=0) => {
      const res=spawnSync(process.execPath,["client.mjs",...args],{cwd:dir,encoding:"utf8",input:JSON.stringify(input),env:{NODE_ENV:"test"}});
      expect(res.status,res.stderr).toBe(expected);
      return res.stdout.trim() ? JSON.parse(res.stdout) : undefined;
    };
    const request=query();
    const plan=run(["fleet-plan"],request);
    expect(plan).toEqual(requirePlan());
    expect(run(["fleet-role","dispatch"],plan)).toEqual(plan.roles[2].assignment);
    const brief=run(["fleet-plan","--brief"],request);
    expect(brief).toMatchObject({format:"fabric1.fleet-summary.v1",selected:plan.selected,external_action_authorized:false});
    expect(JSON.stringify(brief).length).toBeLessThan(JSON.stringify(plan).length/2);
    expect(brief).not.toHaveProperty("source");
    expect(run(["fleet-check"],{request,plan})).toEqual({status:"matched",external_action_authorized:false});
    expect(run(["fleet-check"],{request:query({roles:7}),plan},2)).toMatchObject({status:"different"});
    plan.roles[0].assignment.capabilities=["systems:write"];
    run(["fleet-role","dispatch"],plan,1);
    run(["fleet-role","dispatch"],brief,1);
    run(["fleet-plan","--apply"],request,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
},30000);
