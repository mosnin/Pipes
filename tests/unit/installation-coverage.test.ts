// @vitest-environment node
import {expect,it} from "vitest";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {canonical,coverage} from "../../integrations/fabric1/assignment.mjs";
import {assignmentBook} from "@/lib/skills/assignments";
import {compareDeclaration,manifest,observe,readDeclaration,readDiscovery,drift} from "@/domain/product/contracts/evidence";
import baseline from "@/domain/product/contracts/pipes-2026-12-22.json";
import {assess,explainBundle} from "@/domain/product/contracts/impact";
import {portfolio,type Objective} from "@/domain/product/contracts/portfolio";

const book=assignmentBook();
const mark={at:1754000500000,source:"baseline",accounts:"unchecked",service:"unchecked"} as const;
const query:Objective={mode:"task",required:[],includeChanges:false,limit:4};
const kit=createHash("sha256").update(canonical(book)).digest("hex");
const current=()=>new Map(Object.entries(book.tools).map(([n,t])=>[n,t.proof]));

it("compares only known definitions and preserves missing, changed and duplicate counts",async()=>{
  const proposed=structuredClone(manifest);
  const head=proposed.mcp.tools[0];
  const two=proposed.mcp.tools[1];
  const last=proposed.mcp.tools.pop()!;
  two.effect="unknown-value";
  proposed.mcp.tools.push(head,{...head,name:"sensitive-name"});
  const file=await readDeclaration({...proposed,newField:"sensitive-value"},mark.at);
  expect(file.sections.find(v=>v.key==="tools")).toMatchObject({
    extra:1,repeated:1,missing:[last.name],changed:[head.name,two.name]
  });
  expect(file.sections[0].changed).toEqual(["Product identity"]);
  expect(JSON.stringify(file)).not.toMatch(/sensitive|unknown-value/);
  expect(file.external_action_authorized).toBe(false);
  expect(file.reference).toMatch(/^fci_[a-f0-9]{64}$/);
  expect(file.candidate).toMatch(/^fcd_[a-f0-9]{64}$/);
  const model=assess(book,file);
  expect(model.routeMismatch).toBe(true);
  expect(portfolio(model,book,query).blocked).toMatch(/endpoint/);
  expect(model.totals.work.covered).toBe(0);
});

it("keeps endpoint, ordering, account and contract changes independently reviewable",()=>{
  expect(compareDeclaration(manifest).some(drift)).toBe(false);
  const next=structuredClone(manifest);
  next.mcp.url+="/another";
  next.auth.scopes.reverse();
  next.events.publishes.reverse();
  next.objects.pop();
  const rows=compareDeclaration(next);
  expect(rows.filter(drift).map(v=>v.key)).toEqual(["product","scope","published","objects"]);
  expect(rows[0].changed).toEqual(["MCP endpoint"]);
  expect(rows.filter(r=>r.reordered).map(v=>v.key)).toEqual(["scope","published"]);
  expect(()=>compareDeclaration({...next,id:"another"})).toThrow();
  expect(()=>compareDeclaration({...next,objects:new Array(4097).fill(null)})).toThrow();
});

it("round trips public comparisons and rejects modified, foreign, future and malformed reports",async()=>{
  const report=await observe(baseline,{...mark,source:"public",accounts:"matched",service:"different"});
  const read=(value:unknown)=>readDeclaration(value,mark.at);
  expect(await read({installation:report,rows:["ignored-value"]})).toEqual(report);
  expect(await read(report)).toEqual(report);
  for(const bad of [
    {...report,at:mark.at+90000},{...report,reference:""},{...report,candidate:"other"},
    {...report,external_action_authorized:true},{...report,secret:1},{...report,accounts:"unavailable"},
    {...report,source:"candidate"},{...report,sections:report.sections.slice(1)},
    {...report,sections:report.sections.map(v=>({...v,extra:-1}))},
    {...report,sections:report.sections.map(v=>({...v,missing:["untrusted"]}))},
    {...report,sections:report.sections.map(v=>({...v,changed:[...v.missing]}))},
    null,{}, {installation:undefined}
  ])await expect(read(bad)).rejects.toThrow();
});

it("keeps declarations separate from a scoped listing and rejects fabricated counts",async()=>{
  const file=await observe(manifest,{...mark,source:"candidate"});
  const seen=current();
  seen.delete("plan_repairs");
  seen.set("simulate_assembly","changed");
  const report=coverage(book,"Admetos",seen,kit,mark.at)!;
  expect(report.matched).toBe(seen.size-1);
  const found=await readDiscovery(report,book,mark.at);
  const model=assess(book,file,found);
  expect(model.aligned).toBe(true);
  expect(model.totals.tools).toMatchObject({observed:report.matched,gaps:2,declared:0});
  expect(model.tools.find(t=>t.name==="simulate_assembly")).toMatchObject({status:"Changed",declared:"Declared",seen:"Changed"});
  expect(model.work.find(v=>v.name==="plan-repairs")?.missing).toEqual(["plan_repairs"]);
  expect(model.totals.work.covered).toBe(report.task);
  expect(model.totals.read.covered).toBe(report.read);
  const scoped=assess(book,await observe(baseline,mark),await readDiscovery(coverage(book,"Fabric1",current(),kit,mark.at),book,mark.at));
  expect(scoped.totals.tools.observed).toBe(baseline.mcp.tools.length);
  for(const bad of [
    {...report,source:"Manifest"},{...report,kit:"invalid"},{...report,task:report.task+1},
    {...report,checkedAt:mark.at+80000},{...report,missing:["unknown"]},{...report,extra:[]}
  ])await expect(readDiscovery(bad,book,mark.at)).rejects.toThrow();
});

it("measures gains once per skill and keeps infeasible pins explicit",async()=>{
  const impact=assess(book,await observe(baseline,mark));
  const basic=portfolio(impact,book,query);
  expect(basic.exact).toBe(true);
  expect(basic.baseline).toBe(impact.totals.work.covered);
  expect(basic.best?.changes).toBe(0);
  expect(basic.best?.definitions.every(t=>book.tools[t].effect==="read")).toBe(true);
  const selected=explainBundle(basic.best!.adds,impact,"task");
  expect(selected.completes.sort()).toEqual(basic.best!.adds);
  expect(selected.gaps.map(v=>v.name).sort()).toEqual(basic.best!.definitions);
  const required=["plan-repairs"];
  expect(portfolio(impact,book,{...query,required,limit:0}).blocked).toMatch(/at least 1/);
  const chosen=portfolio(impact,book,{...query,required});
  expect(chosen.best!.definitions).toContain("plan_repairs");
  expect(chosen.best!.adds).toContain("plan-repairs");
  // These illustrative counts change as procedures acquire dependencies.
  const guide=readFileSync("docs/product/installation-coverage.md","utf8");
  const declared=new Map(baseline.mcp.tools.map(t=>[t.name,t.effect]));
  const matching=Object.entries(book.tools).filter(([name,t])=>declared.get(name)===t.effect);
  expect(guide).toContain(Object.keys(book.tools).length+" candidate tools and "+Object.keys(book.skills).length+" skills, "+matching.length+" tools match.");
  expect(guide).toContain("The baseline covers "+basic.baseline+" full skills.");
  expect(guide).toContain("Four extra read definitions could complete "+basic.best!.adds.length+" more");
  expect(guide).toContain("The resulting gain is "+chosen.best!.adds.length+" skills.");
  expect(chosen.bestAt![0]).toBeUndefined();
  expect(portfolio(impact,book,{...query,mode:"read",required:["run-handoff-observer"]}).blocked).toMatch(/no tools/);
  const effect=impact.work.find(v=>v.missing.some(t=>book.tools[t].effect!=="read"))!;
  expect(portfolio(impact,book,{...query,required:[effect.name]}).blocked).toMatch(/change data/);
  for(const bad of [{limit:1.5},{limit:13},{limit:-1},{required:["__proto__"]},{required:[...required,...required]}]){
    expect(()=>portfolio(impact,book,{...query,...bad})).toThrow();
  }
});

it("returns the entire budget frontier, certifies exact runs and bounds truncated searches",async()=>{
  const impact=assess(book,await observe(baseline,mark));
  for(const mode of ["read","task"] as const)for(const includeChanges of [true,false]){
    const goal={...query,mode,includeChanges,limit:12};
    const curve=portfolio(impact,book,goal);
    expect(curve.exact).toBe(true);
    for(let limit=0;limit<=12;limit++){
      const exact=portfolio(impact,book,{...goal,limit});
      const quick=portfolio(impact,book,{...goal,limit},3);
      expect(exact.best).toEqual(curve.bestAt![limit]);
      expect(exact.upper).toBe(exact.best!.adds.length);
      expect(quick.best!.definitions.length).toBeLessThanOrEqual(limit);
      expect(quick.best!.adds.length).toBeLessThanOrEqual(exact.upper!);
      expect(quick.upper!).toBeGreaterThanOrEqual(exact.upper!);
      const use=new Set(quick.best!.definitions);
      expect((mode==="read"?impact.read:impact.work).filter(row=>
        row.required.length&&[...row.missing,...row.changed].every(t=>use.has(t))
      ).length).toBe(quick.baseline+quick.best!.adds.length);
    }
  }
});

it("communicates completion, blocked requests and invalid inputs separately to an offline agent",()=>{
  function run(input:unknown){
    return spawnSync(process.execPath,["scripts/plan-installation.mjs"],{env:{NODE_ENV:"test"},encoding:"utf8",input:JSON.stringify(input)});
  }
  const good=run({declaration:baseline,plan:query,detail:true});
  expect(good.status).toBe(0);
  const detail=JSON.parse(good.stdout);
  expect(detail.definitionsReviewed.length).toBeLessThanOrEqual(query.limit);
  expect(detail.external_action_authorized).toBe(false);
  expect(detail.skills.length).toBe(detail.additional);
  const blocked=run({declaration:baseline,plan:{...query,required:["plan-repairs"],limit:0}});
  expect(blocked.status).toBe(1);
  expect(JSON.parse(blocked.stdout).blocked).toMatch(/at least/);
  const rejected=run({declaration:baseline,plan:{...query,required:["private-data"]}});
  expect(rejected.status).toBe(2);
  expect(rejected.stdout).toBe("");
  expect(rejected.stderr).not.toContain("private-data");
},30000);
