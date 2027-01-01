// @vitest-environment node
import {beforeAll,describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {assemble} from "@/domain/studio/assemble";
import {evaluate} from "@/domain/studio/evaluate";
import {materialize,study,studySchema,type Study} from "@/domain/studio/study";
import {example} from "@/domain/studio/examples";
import {craneSearch} from "@/domain/studio/examples/crane-search";
import {architecturePlan} from "@/domain/studio/architecture/plan";
import {placementSpace} from "@/domain/studio/architecture/space";
import {jointAxes} from "@/domain/studio/architecture/joint";
import {effects} from "@/domain/studio/architecture/effects";
import {evidence} from "@/domain/studio/evidence";
import {engineFor,recheck,summarizeStudy} from "@/domain/studio/ledger";
import {snapshot} from "@/domain/studio/release";

const a=assemble(example("crane")),family=a.book.family!;
const fixed=JSON.parse(readFileSync("docs/product/review/crane-protocol.json","utf8"));
const options=studySchema.parse(craneSearch);
let s:Study;
beforeAll(()=>{s=study(a,craneSearch);},45000);

describe("joint equipment and parameter search",()=>{
  it("preflights the frozen protocol and reserves independent confirmation",()=>{
    expect(craneSearch).toEqual(fixed.request);
    expect(architecturePlan(a,options)).toMatchObject({positions:2,levels:[3],total:"27",affordable:"27",
      designs:27,complete:true,ceiling:8,screening:108,reserved:8,runs:116});
    expect(s.search).toMatchObject({frontier:[17,26],complete:true,evaluated:27,rejected:0});
    expect(s).toMatchObject({selected:17,confirmed:true});
    expect(s.trials).toHaveLength(116);
    expect(s.largestDrift).toBeLessThan(.003);
    const held=s.trials.filter(t=>t.phase==="validation"||t.phase==="finer"&&t.scenario>=2);
    expect(held).toHaveLength(8);
    expect(new Set(held.map(t=>t.candidate))).toEqual(new Set([0,17]));
    expect(held.filter(t=>t.candidate===17).every(t=>t.observations[2]<.0009&&t.observations[3]<.00063)).toBe(true);
    expect(s.candidates[17]).toMatchObject({architecture:{choices:[1,2],indices:[2],changes:3,cost:6,rank:"17"},settings:{gain:130}});
    expect(s.candidates[26]).toMatchObject({architecture:{choices:[2,2],indices:[2],changes:3,cost:8,rank:"26"}});
  });

  it("materializes every candidate as a self-contained model with the recorded measurements",()=>{
    for(const c of s.candidates){
      const branch=assemble(materialize(a,c));
      expect(branch.controls.get("gain")).toBe([85,45,130][c.id%3]);
      if(c.id!==0)expect(branch.book.family).toBeUndefined();
      const target=s.trials.find(t=>t.phase==="design"&&t.scenario===0&&t.candidate===c.id)!;
      expect(evaluate(branch,options.design[0]).readings.map(r=>r.value)).toEqual(target.observations);
    }
    expect(a.controls.get("gain")).toBe(85);
    expect(a.book.family).toEqual(family);
  },30000);

  it("never lets the reserved cases steer the selected design or its explanation",()=>{
    const alternate=study(a,{...craneSearch,validation:[{payload:36,length:2.3}]});
    expect(alternate.confirmed).toBe(false);
    expect(alternate.selected).toBe(17);
    expect(alternate.search).toEqual(s.search);
    expect(alternate.candidates).toEqual(s.candidates);
    expect(effects(alternate,family)).toEqual(effects(s,family));
  },30000);

  it("matches every ordering of the three interventions and both clocks directly",()=>{
    const result=effects(s,family);
    expect(result).toMatchObject({expected:"8",observed:8,usable:8,complete:true});
    expect(result.rows.map(r=>[r.path,r.change,r.needed,r.without?.id,r.without?.missed])).toEqual([
      ["plant.drive","boost",true,8,1],["policy","lead",true,11,2],["gain",130,true,15,2]]);
    expect(result.rows.map(r=>r.without?.failed?.criteria)).toEqual([[0],[1,2,3,4],[0]]);
    for(const r of result.rows)expect(s.trials[r.without!.failed!.index].candidate).toBe(r.without!.id);
    const marginal=[0,0,0],moves=[9,6,2];
    function objective(id:number){
      const values=s.trials.filter(t=>t.candidate===id&&t.phase!=="validation"&&t.scenario<2).map(t=>t.observations[0]);
      expect(values).toHaveLength(4);
      return Math.max(...values);
    }
    for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
      let id=0;
      for(const i of order){
        marginal[i]+=(objective(id+moves[i])-objective(id))/6;
        id+=moves[i];
      }
    }
    result.rows.forEach((r,i)=>expect(r.average).toBeCloseTo(marginal[i],12));
    expect(result.delta).toBeCloseTo(marginal.reduce((v,w)=>v+w),12);
    expect(result.interaction).toBeCloseTo(objective(17)+2*objective(0)-objective(9)-objective(6)-objective(2),12);
    expect(result.rows[1].average).toBeGreaterThan(0);
    expect(result.delta).toBeLessThan(0);
    expect(effects(s,family,0)).toMatchObject({rows:[],expected:"1",delta:0});
  });

  it("never imputes counterfactuals or treats solver drift as evidence of necessity",()=>{
    const sparse=structuredClone(s);
    const row=sparse.trials.find(t=>t.candidate===15&&t.phase==="finer")!;
    row.pair!.ok=false;
    row.pair!.reasons.push("drift");
    const x=effects(sparse,family);
    expect(x).toMatchObject({expected:"8",observed:8,usable:7,complete:false});
    expect(x.interaction).toBeUndefined();
    expect(x.rows.every(r=>r.average===undefined)).toBe(true);
    expect(x.rows[2].needed).toBeUndefined();
    expect(x.rows[1].needed).toBe(true);
    sparse.candidates=sparse.candidates.filter(c=>c.id!==9);
    expect(effects(sparse,family,17).observed).toBe(7);
    expect(()=>effects(sparse,family,9)).toThrow(/valid/);
    expect(()=>effects(s,family,27)).toThrow(/valid/);
  });

  it("reserves the incumbent first, rejects overlapping settings and rejects an oversized plan before simulation",()=>{
    const level={path:"gain",values:[130,45,85,130]};
    expect(jointAxes(a,[level],[])).toEqual([{path:"gain",values:[85,130,45]}]);
    expect(()=>jointAxes(a,[level,level],[])).toThrow(/different/);
    expect(()=>jointAxes(a,[{path:"gain",values:[85]}],[])).toThrow(/different/);
    expect(()=>jointAxes(a,[{path:"missing",values:[0]}],[])).toThrow(/adjustable/);
    expect(()=>jointAxes(a,[{path:"plant.drive.rating",values:[0]}],[])).toThrow(/outside/);
    expect(()=>jointAxes(a,[{path:"gain",values:[Infinity]}],[])).toThrow(/finite/);
    expect(()=>architecturePlan(a,{...options,validation:[{gain:125}]})).toThrow(/separately/);
    expect(()=>architecturePlan(a,{...options,design:[...options.design,{payload:16}]})).toThrow(/Study limit/);
  });

  it("ranks zero-price settings exactly even far above safe integer counts",()=>{
    const f=structuredClone(assemble(example("pumping")).book.family!);
    f.slots=Array.from({length:32},(_,i)=>({...f.slots[0],path:"p"+i}));
    const levels=Array.from({length:6},(_,i)=>({path:"k"+i,values:Array.from({length:65},(_,j)=>j)}));
    const grid=placementSpace(f,undefined,levels);
    expect(grid.total).toBe((1n<<64n)*65n**6n);
    const last=grid.decode(grid.total-1n);
    expect(last).toEqual([...Array(32).fill(3),...Array(6).fill(64)]);
    expect(grid.describe(last)).toMatchObject({cost:224,changes:38,rank:String(grid.total-1n)});
    expect(placementSpace(f,0,levels).affordable).toBe(65n**6n);
  });

  it("respects a zero installation budget and varies a single nested occurrence",()=>{
    const pumps=assemble(example("pumping"));
    const s=study(pumps,{synthesis:{budget:0,trials:6},axes:[{path:"east.factor",values:[.67,1.04]}]});
    expect(s.search).toMatchObject({complete:true,total:"192",affordable:"3",evaluated:3});
    expect(s.candidates[2].architecture).toMatchObject({choices:[0,0,0],indices:[2],cost:0,changes:1});
    const built=assemble(materialize(pumps,s.candidates[2]));
    expect(built.controls.get("east.factor")).toBe(1.04);
    expect(built.controls.get("central.factor")).toBe(pumps.controls.get("central.factor"));
    expect(built.book.family).toBeUndefined();
    expect(effects(s,pumps.book.family!,1).rows[0].average).toBeUndefined();
  });

  it("stores verifiable ranks and levels while keeping model names out of the MLflow packet",async()=>{
    const raw=await evidence(a,evaluate(a),s);
    expect(raw).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/crane.json","utf8")));
    expect(JSON.stringify(raw)).not.toMatch(/plant\.drive|[Pp]ayload|[Cc]rane|[Aa]ngle|[Gg]ain/);
    const release=await snapshot(a);
    const {record}=await summarizeStudy("workspace",release.id,a,s);
    expect(engineFor(s.spec)).toBe("fabric1.codesign.v1");
    expect((await recheck("workspace",release,record)).status).toBe("matched");
  },45000);
});
