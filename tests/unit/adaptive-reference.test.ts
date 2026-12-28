// @vitest-environment node
import {execFileSync} from "node:child_process";
import {it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {adaptiveCooling} from "@/domain/studio/examples/heat-loop";
import {synthesize} from "@/domain/studio/adaptive/search";
import {prepare} from "@/domain/studio/adaptive/partition";
import {duration} from "@/domain/studio/adaptive/duration";

it("agrees with independent exact rack equations and all two-sensor strategies",()=>{
  const result=JSON.parse(execFileSync("python3",["-B","scripts/verify-adaptive.py"],{encoding:"utf8",timeout:30000}));
  const a=assemble(adaptiveCooling());
  const d=duration(prepare(a),{tick:.01,count:400});
  expect(result).toMatchObject({corners:2304,last:"57/50",first:"23/20"});
  expect([String(d.last),String(d.first)]).toEqual([result.last,result.first]);
  expect(result.cases).toHaveLength(288);
  const mismatch=[];
  for(const row of result.cases){
    const [horizon,error,tolerance,depth,cost,leaves]=row;
    const p=synthesize(a,{horizon,tolerance,depth,sensors:a.book.adaptive!.sensors.map(s=>({...s,error}))});
    if((p.cost??null)!==cost||p.leaves!==leaves)mismatch.push({row,cost:p.cost,leaves:p.leaves});
  }
  expect(mismatch).toEqual([]);
},90000);
