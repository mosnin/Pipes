// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {resolve} from "@/domain/studio/modes/compile";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {inspect} from "@/domain/studio/scale/agent";
import {ledger,jointProof,render} from "@/domain/studio/scale/lean";
import {study} from "@/domain/studio/scale/receipt";

const system=assemble(regionalGrid()),units=resolve(system);
const request={budget:24,drivers:[
  {id:"shift",members:units.map(({path})=>({path,states:["day","day","night","night","night","night"]}))},
  ...[0,1,2,3].map(i=>({id:"sector"+i,members:units.slice(i*6,i*6+6)
    .map(({path})=>({path,states:["low","high","high","low","low","high"]}))}))
]};
const result=study(system,request);

it("recomputes eleven joins on the packed conditional populations and binds the ledger to its result",async()=>{
  const s=await result;
  const data=ledger(s),proof=jointProof(s);
  expect(proof).toContain("theorem add_valid");
  expect(proof).toContain("Conditions.project 63 63");
  expect(proof).toContain("Conditions.project 63 7");
  expect(proof).toContain("theorem optimal");
  expect(proof).not.toContain("night");
  expect(data.relations?.leaves.length).toBe(12);
  expect(data.relations?.masks.length).toBe(11);
  expect(proof.match(/theorem step[0-9]+/g)?.length).toBe(11);
  const response=await inspect(system,{request,expected:s.expected,show:"ledger"});
  expect(response).toMatchObject({condition_tables:12,condition_joins:11,ledger:data});
  expect(render(JSON.parse(JSON.stringify(data)))).toBe(proof);
  expect(s.root.fit.count).toBe(s.root.eligible);
  expect(s.investment!.selected).toEqual({cost:24,fit:"17850626",limits:[1512,378]});
},30000);

it("checks empty, impossible, unary and single-block studies without inventing assignments",async()=>{
  const small=assemble(regionalGrid(1,1));
  const policy={drivers:[{...request.drivers[0],members:request.drivers[0].members.slice(0,2)}]};
  for(const observed of [undefined,{[units[0].path+".east.load"]:1e6}]){
    const report=await study(small,{...policy,observed});
    const data=ledger(report);
    expect(data.relations?.leaves[0].length).toBe(observed?0:1);
    expect(data.relations?.masks).toEqual([]);
    expect(report.root.selected).toBe(observed?"0":"20");
    expect(jointProof(report)).toContain("Conditions.total states0");
  }
},30000);

it("bounds and validates every numeric join input before printing source",async()=>{
  const s=await result;
  const make=()=>structuredClone(ledger(s));
  const d=make();d.relations!.leaves[0][0][0]=7;
  expect(()=>render(d)).toThrow(/mask/);
  const dup=make();dup.relations!.leaves[0].push(dup.relations!.leaves[0][0]);
  expect(()=>render(dup)).toThrow(/keys/);
  const wrong=make();wrong.relations!.masks[0]=[7,7];
  expect(()=>render(wrong)).toThrow(/masks/);
  const open=make();open.relations!.masks.at(-1)![1]=7;
  expect(()=>render(open)).toThrow(/closed/);
  const missing=make();missing.relations!.leaves.pop();
  expect(()=>render(missing)).toThrow(/population/);
  const extra=make();extra.relations!.masks.push([0,0]);
  expect(()=>render(extra)).toThrow(/closed/);
  const invalid=make();invalid.relations!.leaves[0][0][1]="0\n#eval 0";
  expect(()=>render(invalid)).toThrow(/ledger/);
  const tally=make();tally.relations!.leaves[0][0][1]="999";
  expect(()=>render(tally)).toThrow(/populations/);
});
