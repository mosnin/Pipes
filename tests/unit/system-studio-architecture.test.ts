// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { extract } from "@/domain/studio/composition";
import { example } from "@/domain/studio/examples";
import { evaluate } from "@/domain/studio/evaluate";
import { materialize, study, type StudyInput } from "@/domain/studio/study";
import { analyzeFailure } from "@/domain/studio/failure/risk";
import { buildCompiler, describePlacement, prepareSearch, setLibrary } from "@/domain/studio/architecture/model";
import { discovery, placementSpace } from "@/domain/studio/architecture/space";
import { evidence } from "@/domain/studio/evidence";
import { snapshot } from "@/domain/studio/release";
import { engineFor, recheck, summarizeStudy } from "@/domain/studio/ledger";
import { diagnose } from "@/domain/studio/resolution";

const model=()=>assemble(example("pumping"));
const settings:StudyInput={synthesis:{budget:15,trials:60,priority:"cost"},design:[{peak:61}],
  validation:[{peak:63}],objective:{reading:3,direction:"max"}};
const setup=()=>structuredClone(model().book.family!);

describe("architecture search under fixed requirements",()=>{
  it("counts, ranks and skips affordable designs with exact integer arithmetic",()=>{
    const f=setup();
    for(let budget=0;budget<=21;budget++) {
      const space=placementSpace(f,budget);
      let count=0n;
      for(let x=0;x<4;x++) for(let y=0;y<4;y++) for(let z=0;z<4;z++) {
        const v=[x,y,z],cost=v.reduce((s,j)=>s+[0,3,5,7][j],0);
        if(cost>budget) {expect(space.describe(v)).toBeUndefined();continue;}
        expect(space.decode(count)).toEqual(v);
        expect(space.describe(v)).toMatchObject({rank:String(count++),cost});
      }
      expect(space.affordable).toBe(count);
      expect(()=>space.decode(count)).toThrow(/rank/);
    }
    f.slots=Array.from({length:32},(_,i)=>({...f.slots[0],path:"x"+i}));
    const big=placementSpace(f);
    expect(big.total).toBe(4n**32n);
    const last=big.decode(big.total-1n);
    expect(last).toEqual(Array(32).fill(3));
    expect(big.describe(last)?.rank).toBe(String(4n**32n-1n));
  });

  it("visits different affordable proposals with reproducible design-only ancestry",()=>{
    const f=setup();
    f.slots=Array.from({length:14},(_,i)=>({...f.slots[0],path:"x"+i}));
    const session=(seed:number)=>{
      const d=discovery(f,{budget:24,priority:"risk",seed,trials:60});
      const result=Array.from({length:d.count},(_,i)=>{
        const p=d.propose();
        expect(p.cost).toBeLessThanOrEqual(24);
        expect(p.parents.every(x=>x<i)).toBe(true);
        d.observe(i,[-p.changes,p.cost]);
        return p;
      });
      expect(d.summary().complete).toBe(false);
      expect(new Set(result.map(p=>p.rank)).size).toBe(60);
      expect(result.some(p=>p.method==="mutation")).toBe(true);
      expect(()=>d.propose()).toThrow(/current design/);
      return result;
    };
    expect(session(19)).toEqual(session(19));
    expect(session(20)).not.toEqual(session(19));
  });

  it("preserves repeated parents, equipment-specific settings and shared causes",()=>{
    const a=model(),compile=buildCompiler(a);
    const v=compile([2,2,1]);
    expect(v.scopes.size).toBe(11);
    expect(v.book.family).toBeUndefined();
    expect(a.book.family).toBeDefined();
    expect(v.scopes.get("east")!.definition).toBe(v.scopes.get("central")!.definition);
    expect(v.scopes.get("west")!.definition).not.toBe(v.scopes.get("east")!.definition);
    expect(v.controls.get("west.factor")).toBe(1.24);
    expect(v.controls.get("east.factor")).toBe(.82);
    const failure=analyzeFailure(v);
    expect(failure.risk).toBeCloseTo(1-(1-.003)*(1-.04**2)**2*(1-.025),14);
    expect(failure.causes.filter(c=>c.uses.length===3).length).toBe(1);
    expect(evaluate(v).demands[0]).toMatchObject({limit:13,peak:12,declared:11});
    expect(evaluate(compile([3,3,3])).demands[0].fits).toBe(false);
    expect(extract(a,"west").family).toBeUndefined();
    expect(compile([0,0,0])).toBe(a);
    expect(()=>compile([0,1,4])).toThrow(/No matching/);
  });

  it("chooses the lowest-cost passing design and breaks equivalent risk ties on reserve",()=>{
    const a=model(),s=study(a,settings);
    expect(s).toMatchObject({selected:40,confirmed:true,search:{total:"64",affordable:"54",evaluated:54,
      complete:true,frontier:[40,41],budget:15,rejected:0}});
    expect(s.trials.length).toBe(112);
    const change=s.candidates[40].architecture!;
    expect(describePlacement(a.book.family!,change.choices)).toEqual([
      {path:"east.pump",implementation:"duplex"},{path:"central.pump",implementation:"duplex"},
      {path:"west.pump",implementation:"rapid"}
    ]);
    expect(change).toMatchObject({cost:13,changes:3,shared:1,instances:11});
    const chosen=s.trials.find(t=>t.candidate===40 && t.phase==="validation")!;
    expect(chosen.observations[3]).toBeCloseTo(307.6,8);
    expect(chosen.observations[4]).toEqual(change.risk);
    expect(materialize(a,s.candidates[40])).toEqual(buildCompiler(a)([2,2,1]).book);
    expect(diagnose(a,s,s.trials.length-1).recordedConfirmation).toBe(true);
    expect(s.trials.filter(t=>t.phase==="design" && t.complete)).toHaveLength(4);
  });

  it("can pursue risk, keep a cheaper design or reject the frozen choice under held-out demand",()=>{
    const a=model();
    const spec={...settings,synthesis:{...settings.synthesis,priority:"risk" as const}};
    const risk=study(a,spec),failed=study(a,{...spec,validation:[{peak:70}]});
    expect(risk).toMatchObject({selected:41,confirmed:true});
    expect(risk.candidates[risk.selected].architecture?.risk).toBeCloseTo(.007777947,9);
    expect(failed.candidates).toEqual(risk.candidates);
    expect(failed.search).toEqual(risk.search);
    expect(failed.selected).toBe(risk.selected);
    expect(failed.confirmed).toBe(false);
    const smaller={...settings,synthesis:{...settings.synthesis,trials:13,seed:3}};
    const s=study(a,smaller),t=study(a,{...smaller,validation:[{peak:71}]});
    expect(s.search?.complete).toBe(false);
    expect(s.candidates).toEqual(t.candidates);
    expect(s.selected).toBe(t.selected);
    expect(t.confirmed).toBe(false);
    expect(s.trials.filter(v=>v.phase==="validation").every(v=>v.candidate===0 || v.candidate===s.selected)).toBe(true);
  });

  it("refuses overlapping slots, port changes, missing requirements and altered resource ceilings",()=>{
    const a=model();
    const attempt=(edit:(v:ReturnType<typeof setup>)=>void)=>{
      const family=setup();
      edit(family);
      return ()=>prepareSearch(assemble(setLibrary(a,family)),[]);
    };
    expect(attempt(v=>{v.slots[1].path="east";})).toThrow(/distinct/);
    expect(attempt(v=>{v.variants[0].model.definitions[0].ports=[];})).toThrow(/port/);
    expect(attempt(v=>{v.variants[0].model.definitions[0].parts[0]={id:"rate",kind:"constant",name:"Rate",unit:"kg",value:17};})).toThrow(/units/);
    expect(attempt(v=>{v.variants[0].model.pools![0].limit=300;})).toThrow(/resource/);
    expect(attempt(v=>{v.variants[0].model.definitions[0].measures.push({name:"Extra",path:"rate",reading:"end"});})).toThrow(/measurement contract/);
    expect(attempt(v=>{v.variants[0].model.time.unit="s";})).toThrow(/time unit/);
    expect(attempt(v=>{v.variants[0].id="duplex";})).toThrow(/Duplicate/);
    expect(attempt(v=>{v.slots[0].options.push("rapid");})).toThrow(/only once/);
    expect(()=>study(a,{...settings,validation:[{"east.pump.rate":54}]})).toThrow(/outside/);
    expect(()=>study(a,{...settings,synthesis:{budget:0}})).toThrow(/budget/);
    expect(()=>study(a,{...settings,finer:false})).toThrow(/paired/);
    expect(()=>study(a,{...settings,axes:[{path:"peak",values:[2]}]})).toThrow(/separately/);
    expect(()=>study(a,{synthesis:{priority:"performance"}})).toThrow(/measurement/);
    expect(()=>study(assemble(example("water")),{synthesis:{}})).toThrow(/library/);
    expect(setLibrary(a,null).family).toBeUndefined();
  });

  it("replays lineage and exports only ordinal choices to numeric tracking",async()=>{
    const a=model(),release=await snapshot(a),s=study(a,{...settings,synthesis:{budget:13,trials:8}});
    const {record}=await summarizeStudy("workspace",release.id,a,s);
    expect(engineFor(s.spec)).toBe("fabric1.architecture.v1");
    expect((await recheck("workspace",release,record)).status).toBe("matched");
    const packet=await evidence(a,evaluate(a),s);
    expect(packet.format).toBe("fabric1.evidence.v4");
    expect(packet.architecture).toMatchObject({budget:13,complete:false,riskIndex:4});
    expect(packet.checks.at(-1)?.max).toBe(.035);
    expect(packet.cases[0].values.length).toBe(packet.checks.length);
    expect(JSON.stringify(packet)).not.toMatch(/pump|water|east|duplex|grid|triplex|station/i);
    record.study.search!.complete=true;
    expect((await recheck("workspace",release,record)).issues).toContain("search");
  });
});
