// @vitest-environment node
import {readFileSync} from "node:fs";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {capacity,kernel} from "@/domain/studio/capacity";
import {example,blank} from "@/domain/studio/examples";
import {MAX_QUANTITY} from "@/domain/studio/format";
import {analyze,certificate,printCertificate,verifyFile} from "@/domain/studio/reservation/review";
import {witness,type Layout,type Row} from "@/domain/studio/reservation/layout";
import {reservationProof} from "@/domain/studio/reservation/proof";
import {pressure} from "@/domain/studio/reservation/pressure";
import {template} from "@/domain/studio/reservation/receipt-template";

function tree(rows:Row[],limit:number):Layout{
  const children=rows.map(()=>[] as number[]),gaps:number[]=[];
  rows.forEach(([parent,v],i)=>{if(i)children[parent].push(i);if(v===null)gaps.push(i);});
  return {children,gaps,rows,limit};
}

// Independent exhaustive oracle. Try every combination of charges, with
// arbitrary amounts for small q. Use a direct, recursive evaluator.
function brute(t:Layout,q:number){
  const xs=t.rows.map(r=>r[1]??0);
  const best=Array(t.gaps.length+1).fill(0);
  function load(i:number):number{
    const list=t.children[i].map(load);
    return xs[i]+(t.rows[i][2]?Math.max(0,...list):list.reduce((a,b)=>a+b,0));
  }
  function assign(i:number,k:number){
    if(i===t.gaps.length){best[k]=Math.max(best[k],load(0));return;}
    for(const v of q<=3?Array.from({length:q+1},(_,i)=>i):[0,q]){
      xs[t.gaps[i]]=v;
      assign(i+1,k+Number(v>0));
    }
  }
  assign(0,0);
  const count=best.findIndex(v=>v>t.limit);
  return {count:count===-1?null:count,peak:Math.max(...best),previous:count>0?Math.max(...best.slice(0,count)):null};
}

it("finds the minimum charged omissions under mixed and tied schedules",()=>{
  let seed=603151;
  const pick=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>9)%n;};
  let needsChoice=false;
  for(let trial=0;trial<144;trial++){
    const t=tree(Array.from({length:3+pick(6)},(_,i):Row=>{
      const x=pick(3)?null:pick(11);
      return [i?pick(i):-1,x,x!==null&&pick(2)?1:0];
    }),pick(32));
    const {frontier}=pressure(t,1);
    for(const q of new Set([0,1,2,3,9,MAX_QUANTITY,...frontier.flatMap(p=>[p.amount,Math.max(0,p.amount-1)])])){
      const p=pressure(t,q);
      const b=brute(t,q);
      if(p.simultaneous<t.gaps.length)needsChoice=true;
      expect({count:p.count,peak:p.peak,previous:p.previous}).toEqual(b);
      expect(p.frontier).toEqual(frontier);
      if(p.count===null)expect(p.trace.fits).toBe(true);
      else{
        expect(p.selected).toHaveLength(p.count);
        expect(p.trace.peak).toBeGreaterThan(t.limit);
        for(const i of p.selected){
          const selection=new Set(p.selected);
          selection.delete(i);
          expect(witness(t,q,selection).fits).toBe(true);
        }
      }
    }
  }
  expect(needsChoice).toBe(true);
});

it("retains an alternative with lower fixed demand and more gaps",()=>{
  // The expensive branch has one omission. A cheaper branch has four.
  // At q=3 neither the known margin nor an independent top-k sum is sharp.
  const t=tree([[-1,0,1],[0,7,0],[1,null,0],[0,null,0],[3,null,0],[3,null,0],[3,null,0]],10);
  expect(pressure(t,3)).toMatchObject({count:4,peak:12,previous:10,selected:[3,4,5,6],
    frontier:[{count:1,amount:4,known:7},{count:4,amount:3,known:0}]});
  expect(pressure(t,4)).toMatchObject({count:1,peak:16,previous:7,selected:[2],trace:{peak:11}});
  expect(pressure(t,2).count).toBeNull();
  for(const amount of [-1,MAX_QUANTITY+1,2.5,NaN])expect(()=>pressure(t,amount)).toThrow();
});

it("checks every installed contribution and preserves the selected mask",async()=>{
  const a=assemble(example("region"));
  const [grid,reserve]=capacity(a);
  const g=await certificate(a,grid.id,1);
  expect(g).toMatchObject({format:"fabric1.reservation.v1",kernel:kernel.wasm,pool:0,
    evidence:{instances:257,known:1392,missing:184,last:{amount:0},first:{amount:1,peak:1576}},
    experiment:{amount:1,minimum:97,previous:1488,replay:1489,peak:1576,simultaneous:184}});
  const r=await certificate(a,reserve.id,1);
  expect(r.experiment).toMatchObject({peak:394,minimum:31,previous:378,replay:379,simultaneous:46});
  const file=printCertificate(r);
  expect(await verifyFile(a,reserve.id,file)).toEqual(r);
  await expect(verifyFile(a,reserve.id,file,2)).rejects.toThrow(/match/);
  await expect(verifyFile(a,grid.id,file)).rejects.toThrow(/match/);
  await expect(verifyFile(a,reserve.id,file.replace('"minimum":31','"minimum":30'))).rejects.toThrow(/match/);
  await expect(verifyFile(a,reserve.id," ".repeat(131073))).rejects.toThrow(/128/);
  const changed=structuredClone(a.book);
  changed.definitions[0].name="Same quantities";
  await expect(verifyFile(assemble(changed),reserve.id,file)).rejects.toThrow(/match/);
  expect(file).not.toContain("district");
  const unsafe=structuredClone(grid);unsafe.shares[1].peak++;
  expect(()=>analyze(unsafe)).toThrow(/Reopen/);
  const proof=reservationProof(g);
  expect(proof).toContain("theorem no_smaller");
  expect(proof).toContain("theorem largest");
  expect(proof).not.toContain("district");
  expect(()=>reservationProof({...g,expected:g.expected+"\n#eval 1"})).toThrow();
  expect(()=>reservationProof({...g,rows:[[0,null,0]]})).toThrow();
  expect(()=>reservationProof({...g,rows:[[-1,-3,0]]})).toThrow();
});

it("distinguishes explicit zero, missing, unlimited in-range, and already over",async()=>{
  const b=blank("Local review");
  b.pools=[{id:"x",name:"Slots",unit:"slot",limit:MAX_QUANTITY}];
  const unknown=await certificate(assemble(b),"x");
  expect(unknown.evidence).toMatchObject({status:"partial",last:{amount:MAX_QUANTITY},first:null});
  expect(reservationProof(unknown)).toContain("theorem all_amounts");
  b.definitions[0].reservations=[{pool:"x",own:0,mode:"exclusive"}];
  const zero=await certificate(assemble(b),"x");
  expect(zero.evidence).toMatchObject({status:"complete",missing:0,last:null,first:null});
  expect(reservationProof(zero)).toContain("theorem unbroken");
  b.pools[0].limit=0;
  b.definitions[0].reservations[0].own=MAX_QUANTITY;
  const over=await certificate(assemble(b),"x");
  expect(over.evidence).toMatchObject({status:"over",last:null,first:{amount:0}});
  expect(over.experiment.minimum).toBe(0);
  expect(reservationProof(over)).toContain("theorem no_allowance");
  await expect(certificate(assemble(b),"other")).rejects.toThrow();
});

it("exports only the checked standalone Lean definitions",()=>{
  const source=(name:string)=>readFileSync("kernels/resource/proof/"+name+".lean","utf8");
  expect(template).toBe(source("Receipt")+"\n"+source("Pressure").replace(/^import Receipt\n/,""));
  expect(template).not.toMatch(/\b(sorry|admit|unsafe|axiom|native_decide|bv_decide|run_cmd)\b/);
});

// One page at a time. A digest is not authority to mutate the system.
it("scopes the compact proof and witness to one installation and ceiling",async()=>{
  const {inspectReservation:read}=await import("@/domain/studio/reservation/agent");
  const a=assemble(example("region"));
  const catalog=await read(a,{show:"catalog"},0,1);
  expect(catalog).toMatchObject({total:2,next:1,items:[["grid",1488,expect.any(String)]]});
  const request={pool:"reserve",amount:1};
  const summary=await read(a,request);
  expect(summary).toMatchObject({amount:1,missing:184,minimum:31,previous:378,replay:379,peak:394,
    simultaneous:46,last:0,first:1,frontier:11,draft_only:true,external_action_authorized:false});
  if(!("expected" in summary))throw Error("No receipt");
  const args={...request,expected:summary.expected};
  const selected=await read(a,{...args,show:"selected"},0,40);
  expect(selected).toMatchObject({total:31,next:4});
  expect(JSON.stringify(selected)).not.toContain("district");
  const proof=await read(a,{...args,show:"proof"});
  expect(proof).toMatchObject({claim:"minimum_overrun",index:1,lean_checked_here:false,
    lean_sha256:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(JSON.stringify(proof).length).toBeLessThan(970);
  expect(await read(a,{...args,show:"ledger"},3,40)).toMatchObject({total:257,next:27});
  expect(await read(a,{...args,show:"missing"},4,2)).toMatchObject({total:184,next:6});
  expect(await read(a,{...args,show:"frontier"},0,1)).toMatchObject({
    total:11,next:1,items:[{amount:31,count:1,known:348}]});
  for(const bad of [{...args,amount:0},{...args,pool:"grid"},{...args,amount:1.2},
    {show:"witness",...request},{...args,show:"catalog"},{...args,save:true},{}])
    await expect(read(a,bad)).rejects.toThrow();
  await expect(read(a,args,3)).rejects.toThrow(/first page/);
  await expect(read(a,{...args,show:"witness"},0,-1)).rejects.toThrow(/offsets/);
});
