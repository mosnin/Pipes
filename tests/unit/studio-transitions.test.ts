// @vitest-environment node
import { expect,it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { orderPlan } from "@/domain/studio/contributions/orders";
import { balance } from "@/domain/studio/examples";
import { changeover,campusChanges } from "@/domain/studio/examples/changeover";
import { campusRequest,design,packet,proposedChanges,solve,tryRound,type Request } from "@/domain/studio/transitions/run";
import { compile,inspectRound,type Rules } from "@/domain/studio/transitions/waves";
import { search,type Fact } from "@/domain/studio/transitions/solver";
import { follow,type Entry } from "@/domain/studio/transitions/ledger";
import { checkTransition } from "@/domain/studio/transitions/agent";

const a=assemble(changeover());
function campus(rule:Partial<Rules>={},hierarchy="flat"){
  const d=design(a,{spec:{...campusChanges,hierarchy},rule:{...campusRequest.rule,...rule}});
  const r=solve(a,d);
  return {d,r,s:r.schedule};
}

it("exposes the two forbidden triples, including one hidden between two good endpoints",()=>{
  const {d,r,s}=campus();
  expect(r.quote).toMatchObject({orders:"720",cases:64,calls:128});
  expect(r.counts).toEqual({checked:64,failed:2,unresolved:0});
  expect(s).toMatchObject({status:"optimal",first:2,best:2,guarantee:0,reachable:62});
  expect(s.levels.map(x=>[x.all,x.meets,x.best])).toEqual([
    ["0","0",undefined],["50","36",0],["540","420",4],["1560","1320",4],["1800","1584",4],["720","648",4]
  ]);
  expect(s.steps.map(w=>w.cases.length)).toEqual([4,16]);
  for(const w of s.steps){
    expect(w.staff).toBeLessThanOrEqual(4);
    for(const i of w.cases)expect(r.facts[i].value).toBeGreaterThanOrEqual(0);
  }
  const hazard=s.hazard!;
  expect(hazard.jobs).toHaveLength(4);
  expect(r.facts[hazard.from].kind).toBe("measured");
  expect(r.facts[hazard.to].kind).toBe("measured");
  expect(r.facts[hazard.witness]).toMatchObject({kind:"failed",value:-4,reason:"criteria"});
  expect(Object.keys(proposedChanges(d,hazard.witness))).toEqual(["east.demand","north.demand","west.demand"]);
  const paths=["east.demand","north.demand","west.demand"];
  for(const j of paths)expect(tryRound(d,r,0,paths.filter(p=>p!==j)).status).toBe("meets");
  expect(tryRound(d,r,0,paths)).toMatchObject({status:"outside",witness:hazard.witness});
  expect(()=>tryRound(d,r,hazard.witness,["east.supply"])).toThrow(/reachable/);
});

it("chooses more reserve, respects a deadline and will not interleave siblings across levels",()=>{
  const reserve=campus({goal:"reserve"}).s;
  expect(reserve).toMatchObject({best:3,first:2,guarantee:4});
  expect(campus({bound:4,rounds:2}).s).toMatchObject({status:"blocked",first:3,steps:[]});
  expect(campus({bound:4}).s.levels[2].meets).toBe("36");
  expect(campus({bound:5}).s).toMatchObject({status:"blocked",steps:[]});
  const {d,r,s}=campus({},"nested");
  expect(s).toMatchObject({status:"optimal",best:3,guarantee:4});
  expect(s.levels.map(t=>t.meets)).toEqual(["0","0","6","36","72","48"]);
  expect(()=>tryRound(d,r,0,["north.demand","east.demand"])).toThrow(/interleave/);
  expect(campus({agents:1}).s.best).toBe(6);
  expect(campus({agents:2,workers:{"east.demand":3}}).s.status).toBe("blocked");
  const {s:limited}=campus({before:[["west.supply","east.supply"]],apart:[["west.supply","west.demand"]]});
  const wave=(job:number)=>limited.steps.findIndex(w=>w.jobs.includes(job));
  expect(wave(5)).toBeGreaterThanOrEqual(0);
  expect(wave(5)).toBeLessThan(wave(1));
  expect(wave(5)).not.toBe(wave(4));
});

it("counts every ordered partition, including exact powers beyond JavaScript safe integers",()=>{
  const paths=Array.from({length:64},(_,i)=>i.toString(2).padStart(6,"0").split("").map(c=>"c"+c).join("."));
  const p=orderPlan(paths,"nested");
  const r=search(compile(p,{agents:64,bound:0}),p.masks.map(()=>({kind:"measured",value:0,coarse:0})));
  expect(r.first).toBe(32);
  expect(r.total).toBe((2n**31n*3n**32n).toString());
  expect(r.meets).toBe(r.total);
  expect(r.levels.at(-1)?.meets).toBe((2n**63n).toString());
  expect(r.stats.rounds).toBe(5120);
  expect(r.reachable).toBe(2732);
});

it("uses the conservative reading for either direction and keeps unknown alternatives separate",()=>{
  const p=orderPlan(["a","b"],"flat");
  const g=compile(p,{agents:2,bound:7,direction:"maximum"});
  const measured=(x:number,y=x):Fact=>({kind:"measured",value:x,coarse:y});
  const unknown:Fact={kind:"unresolved",reason:"simulation"};
  const facts=[measured(2),measured(3),measured(4,8),measured(6,5)];
  expect(search(g,facts)).toMatchObject({status:"optimal",best:2,guarantee:6,total:"3",meets:"1"});
  expect(search(g,[...facts.slice(0,2),unknown,facts[3]])).toMatchObject({status:"feasible",best:2,meets:"1",unresolved:"2"});
  expect(search(g,[...facts.slice(0,2),unknown,unknown])).toMatchObject({status:"unknown",meets:"0",unresolved:"3",steps:[]});
  expect(search(g,[measured(3),measured(2),unknown,measured(8)])).toMatchObject({status:"unknown",unresolved:"1"});
  expect(search(g,[measured(2),measured(8),unknown,unknown])).toMatchObject({status:"blocked",unresolved:"0"});
  expect(()=>search(g,[measured(2)])).toThrow(/every/);
  expect(()=>search(g,[...facts.slice(0,3),measured(Infinity)])).toThrow(/finite/);
});

it("holds a precision failure even with apparently compliant endpoints",()=>{
  const model=assemble(balance("Inventory"));
  const d=design(model,{spec:{target:"level",changes:{rate:12},tolerance:0},rule:{bound:0}});
  const r=solve(model,d);
  expect(r.schedule).toMatchObject({status:"unknown",steps:[],unresolved:"1"});
  expect(r.facts[0].reason).toBe("drift");
  const big=changeover();
  big.time.dt=.0005;
  const b=assemble(big);
  expect(()=>solve(b,design(b,campusRequest))).toThrow(/budget/);
});

it("rejects missing, duplicate and circular prerequisites and invalid probes",()=>{
  const p=orderPlan(["a","b","c"],"flat");
  for(const rule of [
    {agents:65},{rounds:0},{workers:{z:1}},{workers:{a:1.5}},{before:[["a","a"]]},
    {before:[["a","b"],["b","c"],["c","a"]]},{apart:[["a","b"],["b","a"]]},{override:true}
  ])expect(()=>compile(p,{...rule,bound:0})).toThrow();
  const g=compile(p,{bound:0,agents:2,before:[["b","c"]],apart:[["a","b"]]});
  for(const names of [[],["c"],["a","a"],["a","b"],["a","z"]])expect(()=>inspectRound(g,0,names)).toThrow();
  expect(()=>inspectRound(g,1,["c"])).toThrow(/changed/);
  expect(()=>compile(p,{})).toThrow();
});

function act(job:number,round=1):Entry{
  return {kind:"setting",job,round,crew:["w"+job],receipt:"r"+job,value:12,outcome:"confirmed"};
}
function sign(round=1):Entry{
  return {kind:"review",reviewer:"check",receipt:"sign"+round,round,reading:6,accepted:true};
}
async function setup(q:Request=campusRequest){
  const d=design(a,q);
  return packet(a,d,solve(a,d));
}

it("accepts arbitrary completion order within a round and waits for a separate reading",async()=>{
  const p=await setup();
  const replay=(...entries:Entry[])=>follow(p,{plan:p.digest,entries});
  const [first,last]=p.report.schedule.steps;
  const [x,y]=first.jobs.map(j=>act(j));
  expect(replay(y,y)).toMatchObject({status:"waiting",round:1,duplicates:1,pending:[first.jobs[0]],known:first.cases[2]});
  expect(replay(y,x)).toMatchObject({status:"review",known:first.to,pending:[],reviewed:0});
  const next=replay(y,x,sign(),y);
  expect(next).toMatchObject({status:"waiting",round:2,duplicates:1,pending:last.jobs,reviewed:1});
  const rest=[...last.jobs].reverse().map(j=>act(j,2));
  expect(replay(y,x,sign(),...rest,sign(2),sign(2))).toMatchObject({
    status:"complete",known:1,round:2,duplicates:1,reviewed:2,external_action_authorized:false});
  expect(p.external_action_authorized).toBe(false);
  expect(()=>follow(p,{plan:(p.digest+"a").slice(1),entries:[]})).toThrow();
  const alt=await setup({...campusRequest,rule:{bound:1}});
  expect(()=>follow(alt,{plan:p.digest,entries:[]})).toThrow(/different plan/);
  expect((await setup()).digest).toBe(p.digest);
});

it("stops on reordering, conflicting evidence, a missed bound, failed work or reused staff",async()=>{
  const p=await setup();
  const [first,last]=p.report.schedule.steps;
  const [x,y]=first.jobs.map(j=>act(j));
  const reports=[
    [x,sign()],[x,{...y,receipt:x.receipt}],[{...x,value:11}],
    [x,{...y,crew:["w"+first.jobs[0]]}],[{...x,crew:["w0","w1"]}],
    [x,{...y,outcome:"uncertain"}],[x,{...y,outcome:"failed"}],[x,{...x,receipt:"repeat"}],
    [x,y,{...sign(),reviewer:"w"+first.jobs[1]}],[x,y,{...sign(),reading:-1}],
    [x,y,{...sign(),accepted:false}],[x,y,act(last.jobs[0],2)],
    [x,y,sign(),{...act(last.jobs[0],2),crew:["check"]}]
  ];
  for(const log of reports){
    const outcome=follow(p,{plan:p.digest,entries:[...log,y]});
    expect(outcome).toMatchObject({status:"held",stop:log.length-1,pending:[],external_action_authorized:false});
    expect(outcome.issue).toBeTruthy();
  }
  const blocked=await setup({...campusRequest,rule:{bound:7}});
  expect(follow(blocked,{plan:blocked.digest,entries:[]}).status).toBe("held");
});

it("binds summary, options, conflicts, round jobs, trial and receipt pages to the same evidence",async()=>{
  const ask=async(q:object,offset=0,limit=6)=>JSON.parse(JSON.stringify(
    await checkTransition(a,{preset:"changeover",...q},offset,limit)));
  const {source}=JSON.parse(JSON.stringify(await checkTransition(a,{show:"settings"})));
  const quote=await ask({show:"quote",expected:source});
  const reply=await ask({expected:quote.request});
  expect(reply).toMatchObject({status:"optimal",first:2,selected:2,external_action_authorized:false});
  expect(JSON.stringify(reply).length).toBeLessThan(850);
  const expected=reply.digest;
  const options=await ask({show:"options",expected},1,1);
  expect(options).toMatchObject({total:6,next:2,items:[{meets:"36",all:"50"}]});
  const round=await ask({show:"round",expected,round:1});
  expect(round).toMatchObject({staff:2,from:0,check:"meets",combinations:4});
  const bad=await ask({show:"hazard",expected});
  expect(await ask({show:"case",at:bad.witness,expected})).toMatchObject({value:-4,total:3});
  expect(await ask({show:"test",expected,at:0,paths:["east.demand","north.demand","west.demand"]}))
    .toMatchObject({check:"outside",witness:bad.witness});
  expect(await ask({show:"follow",expected,journal:{plan:expected,entries:[act(round.items[0].job)]}}))
    .toMatchObject({position:{status:"waiting"},total:1});
  for(const q of [{show:"quote",expected},{show:"round"},{show:"round",round:4},{show:"follow"},
    {show:"case",at:64},{show:"test",at:0},{expected,rule:{bound:4}},{show:"targets"},{round:1},{spec:campusChanges}])
    await expect(ask(q)).rejects.toThrow();
});
