import {createJiti} from 'jiti';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {openController,replayLines} from '../integrations/fabric1/watch.mjs';
import assert from 'node:assert/strict';
const j=createJiti(resolve("load-watch.cjs"),{alias:{'@':resolve('src')}});
const {assemble}=j('@/domain/studio/assemble');
const {sorter}=j('@/domain/studio/examples/sorter');
const {evaluate,packet}=j('@/domain/studio/watch/report');
const a=assemble(sorter()),base=evaluate(a);
const r=evaluate(a,{...base.plan,mask:base.design.selected.mask});
const {device}=await packet(a,r);
const d=r.x.device;
const total=120000;
let bytes=0;
let invalid=false;
function* feed(){
 let row=0,chunk="";
 for(let i=0;i<total;i++){
   const out=d.memory[row].on;
   const hit=out[Math.floor(i/3)%out.length];
   row=hit.to;
   chunk+=JSON.stringify({step:i+1,...hit.reading})+"\n";
   if(chunk.length>=60000||i+1===total){bytes+=chunk.length;yield chunk;chunk="";}
 }
 if(invalid)yield JSON.stringify({step:total+2,event:"#tick",values:["first","first"]})+"\n";
}
const results=[];
for(let i=0;i<5;i++){
 bytes=0;
 const c=openController(d,device);
 const start=performance.now();
 const result=await replayLines(c,feed());
 const dt=performance.now()-start;
 assert.equal(result.accepted,total);
 assert.equal(result.command,null);
 assert.equal(result.status,'possible');
 results.push(Math.round(dt));
}
const sampleBytes=bytes;
invalid=true;
const last=await replayLines(openController(d,device),feed());
assert.equal(last.failed,total+1);
assert.equal(last.command,undefined);
assert.equal(last.reason,'sequence_gap_or_repeat');
const report={source:'synthetic',device,total,bytes:sampleBytes,ms:results,median:[...results].sort((a,b)=>a-b)[2],last};
assert.equal(report.last.status,"stopped");
console.log(JSON.stringify(report));