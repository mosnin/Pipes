// @vitest-environment node
import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {inferenceService} from "@/domain/studio/examples/inference";
import {incident} from "@/domain/studio/repairs/example";
import {forecast} from "@/domain/studio/repairs/forecast";
import {identify,pin} from "@/domain/studio/repairs/advice";
import {prepare,exposure} from "@/domain/studio/repairs/outage/report";
import {clockExample} from "@/domain/studio/repairs/rates/example";
import {tallyClocks} from "../../integrations/fabric1/clocks.mjs";
import {sealOutage,type OutageBody} from "../../integrations/fabric1/outages.mjs";
import {outageMetrics,rateMetrics} from "../../integrations/fabric1/repair-metrics.mjs";

const book=assemble(inferenceService());
const target={budget:35,allowed:.2,level:.95};
const saved=(key:string)=>JSON.parse(readFileSync("connectors/mlflow/examples/repairs-"+key+".json","utf8"));
const privacy=(d:unknown)=>expect(JSON.stringify(d)).not.toMatch(/f(oc|ce|cl|rq|rp)_|fs_|router|inference|sensitive|cause|private/i);

it("matches the two live plans in the downloadable MLflow comparison",async()=>{
  const cases=await Promise.all([1,2].map(async crews=>{
    const result=forecast(book,"",{...incident(),crews});
    const study=await exposure(result,await pin(book,result),prepare(result,{}));
    return study.record;
  }));
  const keys=cases.map(c=>c.reference);
  const rows=await outageMetrics(cases,keys,target);
  privacy(rows);
  expect(rows).toEqual(saved("outage"));
  expect((await outageMetrics(cases.slice().reverse(),keys.slice().reverse(),target)).rows).toEqual(rows.rows.slice().reverse());
  expect(rows.external_action_authorized).toBe(false);
  await expect(outageMetrics(cases,keys.slice().reverse(),target)).rejects.toThrow();
  await expect(outageMetrics([...cases,...cases],[...keys,...keys],target)).rejects.toThrow();
  await expect(outageMetrics(cases,keys,{...target,allowed:1.1})).rejects.toThrow();
  await expect(outageMetrics(cases,keys,{...target,budget:481})).rejects.toThrow();
  const first=cases[0];
  first.coefficients[0][0]=0;
  expect(rows).toEqual(saved("outage"));
  await expect(outageMetrics(cases,keys,target)).rejects.toThrow();
});

it("requires a shared source, horizon, inspection count, state count and reviewed policy per crew",async()=>{
  const body:OutageBody={format:"fabric1.outage.v1",horizon:60,states:4,inspections:1,degree:1,
    source:"fs_"+"a".repeat(64),request:"frq_"+"1".repeat(64),policy:"frp_"+"2".repeat(64),
    rule:"sensitive",crews:1,mean:30,error:0,coefficients:[[1,0]],external_action_authorized:false};
  const item=await sealOutage(body);
  const pair=async(patch:Partial<OutageBody>)=>{
    const second=await sealOutage({...body,rule:"responsive",...patch});
    return outageMetrics([item,second],[item.reference,second.reference],target);
  };
  for(const bad of [{source:"fs_"+"b".repeat(64)},{states:8},{crews:2},
    {horizon:120,mean:60},{inspections:2,coefficients:[[1,.5],[.5,0]]},
    {request:"frq_"+"c".repeat(64)},{policy:"frp_"+"f".repeat(64)}])
    await expect(pair(bad)).rejects.toThrow();
  const valid=await pair({});
  expect(valid.rows.map(x=>x.priority)).toEqual([1,0]);
  privacy(valid);
  await expect(outageMetrics([],[],target)).rejects.toThrow();
  await expect(outageMetrics(Array(11).fill(item),Array(11).fill(item.reference),target)).rejects.toThrow();
});

it("exports rate evidence without cause names, model IDs or event times and preserves coverage",async()=>{
  const model=incident(),{index}=forecast(book,"",model);
  const {ref}=await identify(book,"",index);
  for(const changed of [false,true]){
    const totals=await tallyClocks(clockExample(ref,changed));
    const data=await rateMetrics(totals,ref,model.groups);
    expect(data).toEqual(saved(changed?"drift":"stable"));
    privacy(data);
    const modified=model.groups.map(g=>({...g,name:"private",causes:["sensitive"]}));
    const copy=await rateMetrics(totals,ref,modified,.99);
    expect(copy).toEqual({...data,coverage:.99});
    await expect(rateMetrics(totals,ref,model.groups.slice(1))).rejects.toThrow();
    await expect(rateMetrics(totals,"frq_"+"5".repeat(64),model.groups)).rejects.toThrow();
    modified[2].repairPerHour=0;
    await expect(rateMetrics(totals,ref,modified)).rejects.toThrow();
    modified[2].repairPerHour=1;
    modified[1].failPerHour=Infinity;
    await expect(rateMetrics(totals,ref,modified)).rejects.toThrow();
    totals.fit[0][0]++;
    expect(data.fit).not.toEqual(totals.fit);
    await expect(rateMetrics(totals,ref,model.groups)).rejects.toThrow();
  }
});
