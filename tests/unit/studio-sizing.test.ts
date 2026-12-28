// @vitest-environment node
import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {capacity} from "@/domain/studio/capacity";
import {buildCompiler} from "@/domain/studio/architecture/model";
import {engineFor,recheck,summarizeStudy} from "@/domain/studio/ledger";
import {snapshot} from "@/domain/studio/release";
import {example} from "@/domain/studio/examples";
import {book,component,constant,mount} from "@/domain/studio/examples/helpers";
import {regionsSizing,regionsCases} from "@/domain/studio/examples/regions-sizing";
import {study} from "@/domain/studio/study";
import {compileTree} from "@/domain/studio/sizing/tree";
import {reduceTree} from "@/domain/studio/sizing/solve";
import {sizeSystem,replayPoint,witness} from "@/domain/studio/sizing/inspect";
import {readPolicy,type Policy} from "@/domain/studio/sizing/policy";
import {sizingStudy} from "@/domain/studio/sizing/study";

const a=assemble(example("regions"));
const ref=JSON.parse(readFileSync("docs/product/review/sizing-reference.json","utf8"));
const config=JSON.parse(readFileSync("docs/product/review/sizing-protocol.json","utf8"));

it("counts a 64-bit design space, pricing and checking every frontier representative",()=>{
  expect(regionsSizing).toEqual(config.policy);
  expect(regionsCases).toEqual(config.cases);
  const {summary,tree,best}=sizeSystem(a,regionsSizing);
  expect(summary).toMatchObject({domain:ref.domain,feasible:ref.feasible,optimal:ref.minimumCostCount,
    best:{rank:ref.rank,value:ref.minimumSurplus,cost:ref.cost}});
  expect(summary.boundaries).toHaveLength(37);
  expect(summary.work.joins).toBeLessThan(500000);
  expect(best?.feasible).toBe(true);
  const levels=summary.boundaries[0].limits[0];
  expect(levels.levels).toEqual(levels.thresholds.length);
  for(const [limit,value] of Object.entries(ref.atTighterLimits)){
    expect(levels.thresholds.filter(t=>t.value<=Number(limit)).at(-1)?.ways??"0").toBe(value);
  }
  const compile=buildCompiler(a);
  expect(summary.frontier.map(p=>{
    const r=replayPoint(tree,p);
    const [reserve,power]=r.rows[0].values;
    const actual=capacity(compile(tree.space.decode(BigInt(p.rank))))[0];
    expect(actual.fits).toBe(true);
    expect(actual.peak).toBe(power);
    return {reserve,power,cost:p.cost,rank:p.rank};
  })).toEqual(ref.frontier);
  const rejected=witness(tree,"14129926622496892199");
  expect(rejected.feasible).toBe(false);
  expect(rejected.rows.filter(v=>!v.local).map(v=>v.path).sort()).toEqual(["east","south","west"]);
  for(const rank of ["-1","00","1e2",ref.domain])expect(()=>witness(tree,rank)).toThrow();
},30000);

it("keeps infeasibility distinct from a stopped calculation and reports the first blocking scope",()=>{
  const p:Policy=structuredClone(regionsSizing);
  p.rules.at(-1)!.max=41899;
  const tree=compileTree(a,p);
  expect(reduceTree(tree)).toMatchObject({blocking:[""],feasible:"0",frontier:[]});
  p.rules[0].min=129;
  const {summary:s}=sizeSystem(a,p);
  expect(s.blocking).toEqual(["north"]);
  expect(s.best).toBeUndefined();
  expect(s.boundaries[0].present).toBe("0");
  expect(s.boundaries.find(b=>b.path==="north")?.limits[0].highest).toBe(128);
  const big:Policy={fields:["lo","hi"].map((id,k)=>({
    id,unit:"code",combine:"sum",source:{table:a.book.family!.slots.flatMap((s,i)=>
      ["",...s.options].map((option,d)=>({option,path:s.path,value:Math.floor(i/8)===k?d*4**(i%8):0})))}
  })),rules:[{path:"",field:"lo",min:0},{path:"",field:"hi",min:0}]};
  expect(()=>sizeSystem(a,big)).toThrow(/distinct summaries|boundary combinations/);
},30000);

it("checks assigned ranks and records independent dynamic confirmation under a separate engine",async()=>{
  const request=sizingStudy(regionsSizing,ref.rank,regionsCases);
  const s=study(a,request);
  expect(s.selected).toBe(1);
  expect(s.confirmed).toBe(true);
  expect(s.trials).toHaveLength(24);
  expect(engineFor(s.spec)).toBe("fabric1.sizing.v1");
  const version=await snapshot(a);
  const {record}=await summarizeStudy("size",version.id,a,s);
  expect((await recheck("size",version,record)).status).toBe("matched");
  expect(()=>study(a,{...request,synthesis:{...request.synthesis,ranks:["1"]}})).toThrow(/sized alternative/);
  expect(()=>study(a,sizingStudy(regionsSizing,"1",regionsCases))).toThrow(/frontier/);
  const pair=s.trials.filter(t=>t.candidate===1&&t.phase==="finer"&&t.scenario>=4);
  expect(pair).toHaveLength(2);
  for(const t of pair){
    expect(t.pair?.ok).toBe(true);
    const expected=ref.queues.validation[t.scenario-4].selected;
    t.observations.slice(0,4).forEach((v,i)=>expect(v).toBeCloseTo(expected[i],4));
  }
},45000);

function nested(){
  const leaf=(id:string,n:number)=>component(id,id,"Measured at this position.",[constant("size","Capacity",n)]);
  const single=leaf("single",2),double=leaf("double",4);
  const wrap=Array.from({length:7},(_,i)=>component("layer"+i,"Layer "+i,"Nested position.",
    i===6?[mount("one","Left","single"),mount("two","Right","single")]:
      [mount("next","Group","layer"+(i+1))]));
  const host=book(1,.5,"hour",...wrap,single);
  const path="next.".repeat(6);
  host.family={variants:[{id:"large",cost:3,model:book(1,.5,"hour",double)}],
    slots:["two","one"].map(k=>({path:path+k,options:["large"]}))};
  const policy:Policy={fields:[{id:"delivered",unit:"1",combine:"sum",source:{constant:"size"}}],
    rules:[{path:"",field:"delivered",min:6}],axis:{field:"delivered",direction:"max"}};
  return {path,policy,host};
}

it("composes at depth seven and honors instance overrides in both original and mounted options",()=>{
  const {path,policy,host}=nested();
  const {summary,tree}=sizeSystem(assemble(host),policy);
  expect(summary).toMatchObject({domain:"4",feasible:"3",optimal:"2",best:{rank:"1",cost:3,value:6}});
  expect(summary.frontier).toHaveLength(2);
  expect(witness(tree,"1").rows.find(r=>r.path===path+"one")?.option).toBe("large");
  const outer=host.definitions[0].parts[0];
  if(outer.kind!=="system")throw Error();
  outer.settings={["next.".repeat(5)+"one.size"]:1};
  const u=sizeSystem(assemble(host),policy);
  expect(witness(u.tree,"1").rows[0].values[0]).toBe(3);
  expect(u.summary.feasible).toBe("0");
  expect(u.summary.blocking).toEqual([""]);
});

it("fails closed on missing values, resource coverage, incompatible units and impossible operations",()=>{
  const p:Policy=structuredClone(regionsSizing);
  expect(()=>readPolicy({...p,rules:[...p.rules,p.rules[0]]})).toThrow(/single rule/);
  expect(()=>readPolicy({...p,extra:0})).toThrow();
  expect(()=>readPolicy({...p,rules:[{field:"rate",path:"",max:8,export:"surplus"}]})).toThrow(/minimum/);
  p.fields[0].unit="job/min";
  expect(()=>sizeSystem(a,p)).toThrow(/whole/);
  p.fields[0]={id:"rate",combine:"sum",unit:"jobs",source:{table:[{option:"",value:1}]}};
  expect(()=>sizeSystem(a,p)).toThrow(/Declare rate/);
  const broken=structuredClone(a.book);
  delete broken.definitions.find(r=>r.id==="region")!.reservations;
  expect(()=>sizeSystem(assemble(broken),regionsSizing)).toThrow(/Declare power/);
});
