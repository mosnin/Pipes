// @vitest-environment node
import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {inferenceService} from "@/domain/studio/examples/inference";
import {exampleRepair,incident} from "@/domain/studio/repairs/example";
import {forecast} from "@/domain/studio/repairs/forecast";
import {pin} from "@/domain/studio/repairs/advice";
import {planRepairs} from "@/domain/studio/repairs/agent";
import {evaluate,shifts} from "@/domain/studio/repairs/outage/bernstein";
import {prepare,exposure,summarize} from "@/domain/studio/repairs/outage/report";
import {budgetCurve,sealOutage,outageReport} from "../../integrations/fabric1/outages.mjs";

const a=assemble(inferenceService()),path="east.alpha";
const study=(n:number,failed:number,rate=0,hours=4,repair=1)=>{
  const spec=exampleRepair(a,path).model;
  Object.assign(spec.groups[0],{failed,failPerHour:rate,repairPerHour:repair});
  return forecast(a,path,{...spec,hours,reviews:n});
};
async function calculate(r:ReturnType<typeof study>,degree=8){
  const id=await pin(a,r),review=prepare(r,{degree});
  const result=await exposure(r,id,review);
  const curve=budgetCurve(result.states.at(-1)!);
  return {result,curve};
}

describe("outage budget arithmetic",()=>{
  it("matches every order statistic and both endpoint masses in the common degree",()=>{
    const k=15,d=8;
    const kernel=shifts(d,k,new Float64Array(k+1).fill(1));
    let worst=0;
    for(let n=0;n<=k;n++)for(let m=0;m<=n+1;m++){
      const row=kernel.all[n][m];
      for(const x of [0,.01,.17,.35,.72,.999,1]){
        const expected=evaluate(Array.from({length:n+1},(_,i)=>Number(i<m)),x);
        worst=Math.max(worst,Math.abs(evaluate(row.above,x)-expected));
      }
      for(const w of [row.low,row.high])expect(w.every(t=>t>=0)).toBe(true);
    }
    expect(worst).toBeLessThan(1e-13);
    expect(kernel.deviation).toBeLessThan(1e-14);
  });
  it("bounds each tail and the excess area when the only possible change is one repair",async()=>{
    for(const n of [1,2,4,17]){
      const {result,curve}=await calculate(study(n,1));
      const margin=result.record.error;
      for(let m=0;m<=240;m+=2){
        const point=curve.risk(m,.2);
        const tail=m===240?0:Math.exp(-m/60);
        const area=60*(Math.exp(-m/60)-Math.exp(-4));
        expect(point.low).toBeLessThanOrEqual(tail+1e-12);
        expect(point.high).toBeGreaterThanOrEqual(tail-1e-12);
        expect(Math.abs(point.above-area)).toBeLessThanOrEqual((240-m)*margin+1e-10);
      }
      expect(Math.abs(curve.entirelyDown-Math.exp(-4))).toBeLessThan(margin);
      expect(curve.uninterrupted).toBeCloseTo(0,9);
      expect(curve.tail(.99).minutes).toBe(240);
      expect(curve.tail(.99).worst).toBe(240);
      const q=curve.tail(.95);
      expect(q.from).toBeLessThanOrEqual(60*Math.log(20));
      expect(q.to).toBeGreaterThanOrEqual(60*Math.log(20));
      expect(Math.abs(q.worst-(60*Math.log(20)+60*(1-20*Math.exp(-4))))).toBeLessThan(240*margin/.05+1e-8);
    }
  });
  it("agrees across review partitions when actions cannot change",async()=>{
    const q=await calculate(study(1,0,.6),8);
    for(const n of [2,4,8,13]){
      const {result,curve}=await calculate(study(n,0,.6),8);
      const tol=result.record.error+q.result.record.error;
      let max=0;
      for(let m=0;m<240;m+=.3){
        max=Math.max(max,Math.abs(curve.survival(m)-q.curve.survival(m)));
      }
      expect(max).toBeLessThan(tol);
      expect(Math.abs(curve.area-q.curve.area)).toBeLessThan(tol*240);
      expect(curve.survival(240)).toBe(0);
      expect(curve.risk(240,0).status).toBe("within");
      expect(curve.risk(120,curve.survival(120)).status).toBe("unresolved");
    }
  });
  it("handles absorbing service, full-shift loss, fractional minutes and the endpoint convention",async()=>{
    for(const n of [1,5]){
      const {result,curve}=await calculate(study(n,0,0,1/60));
      expect(curve.uninterrupted).toBe(1);
      expect(curve.risk(0,.01)).toMatchObject({chance:0,conditional:null,status:"within"});
      expect(curve.tail(.95).minutes).toBe(0);
      for(const state of result.states)expect(budgetCurve(state).survival(0)).toBe(0);
      const down=await calculate(study(n,1,0,1/60,1e-8));
      expect(down.curve.tail(.95).minutes).toBe(1);
      expect(down.curve.risk(1,0)).toMatchObject({chance:0,above:0,high:0});
    }
  });
  it("charges for the whole calculation before allocating large tensors",()=>{
    const r=forecast(a,"",{...incident(),reviews:32});
    expect(prepare(r,{degree:12}).quote.within).toBe(false);
    expect(()=>prepare(r,{degree:11})).toThrow(/degree/);
    expect(()=>prepare(r,{rule:"other"})).toThrow(/fixed|responsive/);
  });
});

describe("portable and scoped outage studies",()=>{
  it("retains a trusted curve, rejects tampering and ignores later changes to the input",async()=>{
    const {result,curve}=await calculate(study(3,0,.12));
    const q=result.record;
    const local=await outageReport(q,q.reference);
    expect(local.risk(20,.2)).toEqual(curve.risk(20,.2));
    expect(local.external_action_authorized).toBe(false);
    const copy=structuredClone(q);
    copy.coefficients[0][1]*=.9;
    await expect(outageReport(copy,q.reference)).rejects.toThrow();
    await expect(outageReport(q,"foc_"+"a".repeat(64))).rejects.toThrow();
    await expect(outageReport({...q,external_action_authorized:true},q.reference)).rejects.toThrow();
    const current=result.states.at(-1)!;
    await expect(sealOutage({...current,mean:0})).rejects.toThrow();
    await expect(sealOutage({...current,extra:"unreviewed"} as typeof current)).rejects.toThrow();
    q.coefficients[0].fill(0);
    expect(local.survival(21)).toEqual(curve.survival(21));
    expect(()=>local.risk(-1,.2)).toThrow();
    expect(()=>local.tail(1)).toThrow();
    expect(()=>local.risk(0,1.001)).toThrow();
  });
  it("quotes, evaluates, exports and pages the same reviewed inspection policy",async()=>{
    const r=study(4,1,.02),id=await pin(a,r);
    const risk={budget:32,allowed:.2,level:.95,degree:8};
    const q={path,spec:r.index.model,risk,expected:id.digest};
    const ask=(show:string)=>planRepairs(a,{...q,show});
    expect(await ask("exposure-cost")).toMatchObject({within:true,rule:"responsive",states:2,digest:id.digest});
    const compact=await ask("exposure");
    const full=await ask("exposure-file");
    if(!("record" in full)||!full.record||!("reference" in compact)||typeof compact.reference!=="string")throw Error();
    const lookup=await outageReport(full.record,compact.reference);
    expect(compact).toMatchObject({risk:lookup.risk(32,.2),tail:lookup.tail(.95),external_action_authorized:false});
    const page=await planRepairs(a,{...q,show:"exposure-history"},1,2);
    expect(page).toMatchObject({total:4,next:3,items:[{elapsed:120},{elapsed:180}]});
    expect((await ask("exposure"))).toEqual(compact);
    for(const change of [
      {expected:undefined},{expected:id.ref},{expected:"frp_"+"0".repeat(64)},
      {show:"choice"},{show:"timeline"},{risk:{...risk,budget:380}},
      {risk:{...risk,level:1}},{rule:"unknown"},{step:0},{risk:undefined}
    ])await expect(planRepairs(a,{...q,show:"exposure",...change})).rejects.toThrow();
  });
  it("keeps the whole-shift atom in the severe average",async()=>{
    const {result}=await calculate(study(1,1,0,.5,.1));
    const state=result.states[0];
    const decision=summarize(state,{budget:29.99,allowed:.8,level:.95});
    expect(decision.risk.status).toBe("over");
    expect(decision.entirelyDown).toBeCloseTo(Math.exp(-.05),8);
    expect(decision.tail).toMatchObject({minutes:30,worst:30});
  });
});
