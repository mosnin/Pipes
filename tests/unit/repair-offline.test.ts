// @vitest-environment node
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {inferenceService} from "@/domain/studio/examples/inference";
import {incident} from "@/domain/studio/repairs/example";
import {forecast} from "@/domain/studio/repairs/forecast";
import {exportPolicy} from "@/domain/studio/repairs/advice";
import {repairPolicy} from "../../integrations/fabric1/repairs.mjs";

const a=assemble(inferenceService());
const input=incident();
const r=forecast(a,"",input);

it("matches every action and team at every inspection and isolates the loaded policy",async()=>{
  for(const crews of [1,2,5]){
    const study=crews===1?r:forecast(a,"",{...input,crews});
    const file=structuredClone(await exportPolicy(a,study));
    const plan=repairPolicy(file,file.digest);
    file.model.policies.reverse();file.rows.reverse();file.model.crews=10;
    expect(plan.groups).toEqual(["router","identity","eastPower","westPower","east","west"]);
    expect(plan).toMatchObject({states:256,reviews:8,periodHours:1,crews});
    for(let step=0;step<study.stages.length;step++){
      for(let state=0;state<study.index.states;state++){
        const counts=study.index.counts[state];
        const i=study.stages[step].choices[state];
        const q=plan.choice(step,counts);
        if(q.rule!==input.policies[i].id||q.state!==state||q.step!==step||q.external_action_authorized!==false||
          JSON.stringify(q.teams)!==JSON.stringify(study.index.dispatch(state,i)))throw Error("decision mismatch");
      }
    }
  }
});

it("requires a separate reference, full observations and a complete unmodified table",async()=>{
  const file=await exportPolicy(a,r);
  const load=(arg:unknown)=>repairPolicy(arg,file.digest);
  const plan=load(file);
  expect(()=>repairPolicy(file,file.ref)).toThrow();
  expect(()=>repairPolicy(file,"frp_"+"0".repeat(64))).toThrow();
  for(const patch of [
    {source:"fs_"+"1".repeat(64)},{ref:file.source},{path:"east"},{external_action_authorized:true},
    {model:{...file.model,crews:2}},{rows:[]},{rows:file.rows.map(s=>s.slice(1))},{stride:file.stride.slice().reverse()},
    {rows:file.rows.map(s=>s.replace(/[0-3]/,v=>String((Number(v)+1)%4)))},
    {rows:file.rows.map(s=>"9"+s.slice(1))},{rows:file.rows.map(s=>"x"+s.slice(1))}
  ])expect(()=>load({...file,...patch})).toThrow();
  for(const k of [1.5,-1,8,NaN,Infinity])expect(()=>plan.choice(k,[0,0,1,1,1,0])).toThrow();
  for(const ns of [[0,0,1,1],[2,0,1,1,1,0],[0,-1,1,1,1,0],[0,0,1,1,1.2,0],Array(6)])expect(()=>plan.choice(4,ns)).toThrow();
  const altered=load({...file,analysis:[],summary:{states:256,bestFixed:{id:"east"}}});
  expect(altered.choice(4,[0,0,1,1,1,0])).toEqual(plan.choice(4,[0,0,1,1,1,0]));
});

it("reads exactly one CLI observation with no token, ambient network or sensitive error output",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"repair-policy-"));
  try{
    const file=await exportPolicy(a,r);
    const name=join(dir,"private.json");
    const cli=(counts:string)=>spawnSync(process.execPath,["integrations/fabric1/repairs.mjs",name,file.digest,"4",counts],
      {encoding:"utf8",timeout:5000,env:{NODE_ENV:"test"}});
    writeFileSync(name,JSON.stringify(file));
    const ok=cli("0,0,1,1,1,0");
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toEqual({step:4,state:28,rule:"west",teams:[0,0,0,1,0,0],external_action_authorized:false});
    writeFileSync(name,'{"proprietary":invalid}');
    const bad=cli("0,0,1,1,1,0");
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe("");
    expect(bad.stderr).not.toMatch(/proprietary|private|0,0,1/);
  }finally{rmSync(dir,{force:true,recursive:true});}
});
