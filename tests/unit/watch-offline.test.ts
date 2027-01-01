import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { sorter, carousel } from "@/domain/studio/examples/sorter";
import { evaluate,lines,packet } from "@/domain/studio/watch/report";

async function example(book=sorter()){
  const a=assemble(book),seed=evaluate(a);
  const report=evaluate(a,{...seed.plan,mask:seed.design.selected!.mask});
  const file=await packet(a,report);
  if(report.x.status!=="ready")throw new Error("Not ready");
  const kit=await import(/* @vite-ignore */resolve("integrations/fabric1/watch.mjs"));
  const d=report.x.device;
  return {d,expected:file.device!,open:()=>kit.openController(d,file.device),kit};
}

describe("offline observation replay",()=>{
  it("accepts every transition exported by Studio over arbitrary JSON line boundaries",async()=>{
    const {d,open,kit}=await example();
    const start=d.memory[0];
    for(const first of start.on){
      const second=d.memory[first.to].on[0];
      const data=lines([first.reading,second.reading]);
      const want={status:"possible",row:second.to,command:d.memory[second.to].command,accepted:2,external_action_authorized:false};
      for(const parts of [[data],[data.trim()],data.split(""),[data.replaceAll("\n","\r\n")]]){
        expect(await kit.replayLines(open(),parts)).toMatchObject(want);
      }
    }
  });
  it("pins the reviewed table and stops without printing rejected readings or further commands",async()=>{
    const {d,open,kit,expected}=await example();
    const first=d.memory[0].on[0];
    const report={step:1,...first.reading};
    const json=JSON.stringify(report);
    expect(()=>kit.openController(d,"fwd_"+"0".repeat(64))).toThrow("controller_changed");
    expect(()=>kit.openController({...d,external_action_authorized:true},expected)).toThrow("controller_format");
    for(const chunk of [json,JSON.stringify({...report,step:3}),JSON.stringify({...report,step:2,event:"withheld"}),
      '{"step":2,"values":[]}',"invalid",Buffer.from([0xff]),"x".repeat(65537)]){
      const res=await kit.replayLines(open(),[json+"\n",chunk]);
      expect(res).toMatchObject({status:"stopped",accepted:1,failed:2,external_action_authorized:false});
      expect(res).not.toHaveProperty("command");
      expect(JSON.stringify(res)).not.toContain("withheld");
    }
    const stuck=open();
    expect(stuck.observe({...report,step:2})).toBe(false);
    expect(stuck.observe(report)).toBe(false);
    const snapshot=open();
    d.memory[first.to].command="changed";
    expect(snapshot.observe(report)).toBe(true);
    expect(snapshot.status().command).toBe("advance");
    expect(()=>open()).toThrow();
  });
  it("follows a memory policy through 10,000 acknowledgements with no network dependencies",async()=>{
    const {d,open}=await example(carousel());
    const control=open();
    let row=0;
    for(let step=1;step<=10000;step++){
      const hit=d.memory[row].on[0];
      if(!control.observe({step,...hit.reading}))throw new Error("Replay stopped early.");
      row=hit.to;
    }
    expect(control.status()).toMatchObject({status:"possible",row,accepted:10000,command:d.memory[row].command});
  });
});
