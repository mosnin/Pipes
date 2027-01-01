import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {rotatingDispatch} from "@/domain/studio/examples/handoff";
import {analyze} from "@/domain/studio/equivalence/model";
import {pin,restore,witness} from "@/domain/studio/equivalence/record";
import {inspectSwitching} from "@/domain/studio/switching/agent";

const east="east.backlog.offset",west="west.backlog.offset";
const compare={settings:{"east.gain":1.5},sources:[east,west],readings:[east,west]};
const a=assemble(rotatingDispatch()),r=analyze(a,compare);

describe("Reusable response proof",()=>{
  it("replays every span without trusting conclusions or re-running search",async()=>{
    const file=await pin(a,r);
    const checked=await restore(a,JSON.stringify(file));
    expect(checked.file).toEqual(file);
    expect(checked.result.work.search).toBe(0);
    expect(checked.result.sheets).toEqual(r.sheets);
    expect(witness(checked.result,0,0)).toMatchObject({order:2,changes:1,gap:"55/4"});
    const stale=rotatingDispatch();
    stale.time.stop+=1;
    await expect(restore(assemble(stale),JSON.stringify(file))).rejects.toThrow(/revision/);
    const cut=structuredClone(file);
    cut.proof[0].pop();
    await expect(restore(a,JSON.stringify(cut))).rejects.toThrow(/proof/);
    for(const q of [
      {...file,report:{...file.report,different:0}},
      {...file,expected:"fqr_"+"0".repeat(64)},
      {...file,external_action_authorized:true},
      {...file,report:{...file.report,rights:["control"]}},
      {...file,plan:{...file.plan,settings:{"east.gain":4}}}
    ])await expect(restore(a,JSON.stringify(q))).rejects.toThrow();
    await expect(restore(a," ".repeat(524289))).rejects.toThrow(/512/);
  });
  it("keeps small answers pinned through pagination, comparisons and timed challenges",async()=>{
    const call=(q:object={},offset=0)=>inspectSwitching(a,{compare,...q},offset,1);
    const summary=await call();
    expect(JSON.stringify(summary).length).toBeLessThan(512);
    expect(summary).toMatchObject({verdict:"different",first:[0,0,1],total:4,onlyAfterSwitch:1,external_action_authorized:false});
    if(!summary||typeof summary!=="object"||!("expected" in summary))throw Error("Missing response reference");
    const {expected}=summary;
    expect(await call({show:"cells",expected},2)).toMatchObject({next:3,items:[{input:1,reading:0,witness:null}]});
    expect(await call({show:"witness",expected},1)).toMatchObject({gap:"55/4",next:null,items:[{mode:"work",power:1}]});
    expect(await call({show:"witness",expected,regime:0})).toMatchObject({match:true});
    expect(await call({show:"timed",expected,durations:[1,2]})).toMatchObject({separated:true,visits:[{duration:"1"},{duration:"2"}]});
    expect(await call({show:"samples",expected})).toMatchObject({items:[{left:1,right:1,gap:0}]});
    expect(await call({show:"columns",expected})).toMatchObject({items:[[0,-1]]});
    expect(await call({show:"file",expected})).toMatchObject({file:await pin(a,r)});
    await expect(call({show:"samples"})).rejects.toThrow(/expected/);
    await expect(call({show:"cells",expected,compare:{...compare,settings:{}}})).rejects.toThrow(/changed/);
    await expect(call({show:"witness",expected,regime:3})).rejects.toThrow(/listed/);
    await expect(call({show:"timed",expected,durations:[1]})).rejects.toThrow(/duration/);
    await expect(call({show:"timed",expected,reading:2})).rejects.toThrow(/reading/);
    await expect(call({show:"file",expected},1)).rejects.toThrow(/offset/);
    await expect(call({show:"file",expected,plan:{}})).rejects.toThrow();
  });
});
