// @vitest-environment node
import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {book,component,constant,mount} from "@/domain/studio/examples/helpers";
import {inferenceService} from "@/domain/studio/examples/inference";
import {exampleRepair,incident} from "@/domain/studio/repairs/example";
import {indexModel,type RepairModel} from "@/domain/studio/repairs/model";
import {poisson} from "@/domain/studio/repairs/grid";
import {forecast} from "@/domain/studio/repairs/forecast";
import {planRepairs} from "@/domain/studio/repairs/agent";
import {ranking,exportPolicy,stateIndex,pin} from "@/domain/studio/repairs/advice";

const a=assemble(inferenceService());
const leaf="east.alpha";
function single(failed:number,loss:number,repair:number,hours=4,reviews=4){
  const s=exampleRepair(a,leaf).model;
  Object.assign(s.groups[0],{failed,failPerHour:loss,repairPerHour:repair});
  return forecast(a,leaf,{...s,hours,reviews});
}

describe("stochastic service and recovery",()=>{
  it("matches exact two-state availability, first passage and downtime with either initial state",()=>{
    for(const failed of [0,1])for(const loss of [.35,0])for(const reviews of [1,7,48]){
      const repair=1.2,T=4,k=loss+repair,d=loss/k;
      const z=single(failed,loss,repair,T,reviews);
      const r=z.primary.final;
      const rate=failed?repair:loss;
      const dwell=d*T+(failed-d)*(-Math.expm1(-k*T))/k;
      expect(r.down).toBeCloseTo(d+(failed-d)*Math.exp(-k*T),11);
      expect(r.first).toBeCloseTo(1-Math.exp(-rate*T),11);
      expect(r.minutes).toBeCloseTo(60*dwell,9);
      expect(r.busy).toBeCloseTo(dwell,11);
      expect(r.waiting).toBe(0);
      expect(r.losses).toBeCloseTo((T-dwell)*loss,10);
      expect(r.restores).toBeCloseTo(dwell*repair,10);
      expect(z.primary.untilMinutes).toBeCloseTo(60*(rate?(1-Math.exp(-rate*T))/rate:T),9);
      expect(z.checks.balanceError).toBeLessThan(1e-10);
      expect(z.minutesSaved).toBe(0);
    }
  });
  it("computes the first-crossing flux for a rare break even after most parts are restored",()=>{
    const {final}=single(0,1e-8,48,1,24).primary;
    expect(final.down).toBeCloseTo(1e-8/48,17);
    expect(final.first).toBeCloseTo(-Math.expm1(-1e-8),18);
    expect(final.losses).toBeGreaterThan(final.first);
  });
  it("preserves dwell and endpoint mass up to the bounded step mean",()=>{
    for(const m of [0,1e-10,.1,.9,2.3,30,64]){
      const w=poisson(m,3,48);
      expect(w.omitted*48).toBeLessThan(1e-13);
      expect(w.time.reduce((x,y)=>x+y)).toBeCloseTo(3,12);
      expect(w.tail[0]).toBeCloseTo(1,12);
      expect(w.prob.reduce((x,y)=>x+y)).toBeCloseTo(1,12);
    }
    expect(()=>poisson(65,3,1)).toThrow(/period/);
  });
  it("keeps a shared cause once and rejects swapping parts that support different quorums",()=>{
    const s=incident();
    const x=indexModel(a,"",s);
    expect(x).toMatchObject({shared:["@identity"],causes:10,states:256,raw:"1024"});
    expect(x.down[x.steps[1]]).toBe(1);
    expect(x.down[2*x.steps[4]]).toBe(0);
    expect(x.down[2*x.steps[4]+2*x.steps[5]]).toBe(1);
    for(let n=0;n<x.states;n++)expect(stateIndex(x,x.counts[n])).toBe(n);
    [s.groups[4].causes[1],s.groups[5].causes[1]]=[s.groups[5].causes[1],s.groups[4].causes[1]];
    expect(()=>indexModel(a,"",s)).toThrow(/different roles/);
    expect(()=>indexModel(a,leaf,incident())).toThrow(/Unknown cause/);
  });
  it("lumps 176 labelled parts under independent nested thresholds and checks a binomial law",()=>{
    const sizes=[48,128],basis="Station unavailable";
    const defs=sizes.map((n,i)=>{
      const d=component("site"+i,"Site "+i,"Independent parts",[constant("rate","Rate",1)]);
      const events=Array.from({length:n},(_,j)=>({id:"t"+j,name:"Part "+j,probability:.1}));
      d.faults={basis,top:"offline",events,gates:[{id:"offline",name:"Offline",threshold:1,inputs:events.map(e=>e.id)}]};
      return d;
    });
    const root=component("region","Region","Independent sites",[mount("site0","First site"),mount("site1","Second site"),constant("cap","Capacity",1)]);
    root.faults={basis,top:"both",events:[],gates:[{id:"both",name:"Both lost",threshold:2,inputs:defs.map(d=>d.id+".failure")}]};
    const b=assemble(book(6,1,"s",root,...defs));
    const s:RepairModel={hours:.5,crews:176,reviews:2,
      policies:[{id:"single",name:"Single",priority:["site0","site1"]}],
      groups:defs.map(d=>({id:d.id,name:d.name,failed:0,failPerHour:.1,repairPerHour:.1,
        causes:d.faults!.events.map(e=>d.id+"."+e.id)}))};
    const z=forecast(b,"",s);
    expect(z.index.states).toBe(49*129);
    expect(z.index.raw).toBe((1n<<176n).toString());
    const p=.5*(1-Math.exp(-.2*.5));
    const expected=sizes.map(n=>1-(1-p)**n).reduce((x,y)=>x*y);
    expect(z.primary.final.down).toBeCloseTo(expected,10);
    expect(z.primary.final.waiting).toBe(0);
    expect(()=>forecast(b,"",{...s,reviews:48,policies:Array.from({length:8},(_,i)=>({...s.policies[0],id:"p"+i}))})).toThrow(/sparse/);
  });
  it("beats a fixed ranking without observing between reviews or adding crews",()=>{
    const s=incident(),study=(reviews:number,crews=1)=>forecast(a,"",{...s,reviews,crews});
    const r=study(8);
    expect(r.roster).toEqual({checked:1024,engine:"pion-wasm"});
    expect(r.primary.final.minutes).toBeCloseTo(31.230012,5);
    expect(r.primary.final.first).toBeCloseTo(.375323,5);
    expect(r.primary.final.down).toBeCloseTo(.108673,5);
    expect(r.primary.final.waiting).toBeCloseTo(4.643134,5);
    expect(r.best.id).toBe("power");
    expect(r.best.final.minutes).toBeCloseTo(37.172069,5);
    expect(r.status).toBe("within");
    expect(r.fixedStatus).toBe("over");
    expect(study(1).minutesSaved).toBeCloseTo(0,9);
    expect(study(2).primary.final.minutes).toBeGreaterThan(study(4).primary.final.minutes);
    expect(study(8,2).primary.final.minutes).toBeCloseTo(17.38,2);
    const q=ranking(r,stateIndex(r.index,[0,0,1,1,1,0]),4);
    expect(q.down).toBe(true);
    expect(q.choice.rule).toBe("west");
    expect(q.choice.teams).toEqual([0,0,0,1,0,0]);
    expect(q.choice.minutes).toBeCloseTo(129.0946,3);
    for(let i=0;i<r.stages.length;i++){
      expect(r.primary.clock[i+1].rules.reduce((a,b)=>a+b)).toBeCloseTo(1,11);
      for(let n=0;n<r.index.states;n++){
        const u=ranking(r,n,i);
        if(u.choice.extraMinutes>r.resolution||u.options.some(p=>p.minutes<u.choice.minutes-r.resolution))
          throw new Error("Choice disagrees with backwards value");
        for(const p of u.options)if(p.teams.reduce((a,b)=>a+b)!==Math.min(r.index.failed[n],s.crews))throw new Error("Idle or excess crew");
      }
    }
  });
  it("exports a portable row policy with a revision and request binding",async()=>{
    const s=incident(),r=forecast(a,"",s);
    const file=await exportPolicy(a,r);
    expect(file.format).toBe("fabric1.repair-policy.v1");
    expect(file.external_action_authorized).toBe(false);
    expect(file.rows).toHaveLength(s.reviews);
    expect(file.rows[4][28]).toBe("2");
    expect(file).toMatchObject(await pin(a,forecast(a,"",JSON.parse(JSON.stringify(s)))));
    const next=await pin(a,forecast(a,"",{...s,limitMinutes:34}));
    expect(next.rows).toEqual(file.rows);
    expect(next.ref).not.toBe(file.ref);
    expect(next.digest).not.toBe(file.digest);
    expect(next.source).toBe(file.source);
    const changed=inferenceService();
    changed.definitions[0].faults!.events[0].probability=.003;
    const b=assemble(changed);
    const edited=forecast(b,"",s);
    expect(edited.primary.final).toEqual(r.primary.final);
    expect((await pin(b,edited)).source).not.toBe(file.source);
    await expect(planRepairs(b,{preset:"inference"})).rejects.toThrow(/original/);
    expect(forecast(a,"",{...s,limitMinutes:r.primary.final.minutes}).status).toBe("close");
  });
  it("paginates policy, state and clock data, including when down at time zero",async()=>{
    const spec=incident();
    spec.groups[0].failed=1;
    const summary=await planRepairs(a,{spec});
    expect(summary).toMatchObject({startsDown:true,afterInspection:{firstRecovery:expect.any(Number)}});
    const {digest:expected}=summary as {digest:string};
    const ask=(show:string,extra:object={},offset=0)=>planRepairs(a,{show,spec,expected,...extra},offset,2);
    expect(await ask("timeline",{rule:"west"})).toMatchObject({total:9,next:2,first:"recovered"});
    expect(await ask("states",{step:0})).toMatchObject({total:256,items:[{state:1,mass:1,down:true},{mass:0}]});
    expect(await ask("groups",{},4)).toMatchObject({items:[{stride:16},{stride:64}]});
    expect(await ask("policies")).toMatchObject({total:4,next:2});
    expect(await ask("rows",{},2)).toMatchObject({items:[{step:2,choices:expect.stringMatching(/^[0-3]{256}$/)}],next:3});
    expect(await ask("choice",{step:0,counts:spec.groups.map(g=>g.failed)})).toMatchObject({state:1,mass:1});
    await expect(ask("states",{step:8})).rejects.toThrow(/step/);
    await expect(ask("states",{step:4,counts:[0]})).rejects.toThrow(/counts/);
    await expect(ask("choice",{step:0,counts:[0]})).rejects.toThrow(/whole/);
    await expect(ask("timeline",{rule:"unknown"})).rejects.toThrow(/rule/);
  });
  it("fails closed on incomplete models, bad thresholds, excessive rates and incomplete observation",async()=>{
    const bad=(change:(s:RepairModel)=>void,pattern:RegExp)=>{
      const s=incident();change(s);expect(()=>forecast(a,"",s)).toThrow(pattern);
    };
    bad(s=>s.groups.pop(),/hourly rates/);
    bad(s=>s.groups[1].causes.push("ingress"),/only once/);
    bad(s=>s.groups[2].failed=2,/Too many/);
    bad(s=>s.groups[0].repairPerHour=0,/positive/);
    bad(s=>s.policies[1].id="east" + "!",/input/);
    bad(s=>s.policies[2].id="east",/unique/);
    bad(s=>s.policies[0].priority.pop(),/exactly once/);
    bad(s=>s.groups[0].failPerHour=500,/period/);
    bad(s=>s.crews=11,/one crew/);
    await expect(planRepairs(a,{show:"choice",preset:"inference",step:1,counts:[1]})).rejects.toThrow(/Pin/);
    await expect(planRepairs(a,{preset:"inference",show:"quote",write:true})).rejects.toThrow(/input/);
    await expect(planRepairs(a,{preset:"inference",show:"causes"})).rejects.toThrow(/rates/);
  });
});
