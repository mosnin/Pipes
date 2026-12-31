// @vitest-environment node
import {expect, it, vi} from "vitest";
import {readFileSync} from "node:fs";
import {ledger,render} from "@/domain/studio/allowance/proof";
import {activeLines,chart} from "@/domain/studio/allowance/plot";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {inspect} from "@/domain/studio/allowance/agent";
import {certify,verify} from "@/domain/studio/allowance/record";
import {project,solve,paths,type Part} from "@/domain/studio/allowance/solve";
import {assemble} from "@/domain/studio/assemble";
import {capacity} from "@/domain/studio/capacity";
import {pumping} from "@/domain/studio/examples/pumping";
import {regions} from "@/domain/studio/examples/regions";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {MAX_QUANTITY} from "@/domain/studio/format";

const source=assemble(regions()), pool=capacity(source)[0];
const request={pool:"power",path:"north.unit1",copies:"definition",change:"replace",ask:1550} as const;
const plan=project(source,pool,request);
const fixed=(parent:number,own:number,exclusive=false,selected=false):Part=>
  ({parent,slot:"unit",definition:"unit",selected,own,exclusive});
const target=(parent:number)=>fixed(parent,0,false,true);

it("isolates mutable supply limits in fresh examples and stored alternatives",()=>{
  for(const build of [regions,pumping]){
    const first=build(), limit=first.pools![0].limit;
    const installed=first.family!.variants[0].model.pools![0];
    first.pools![0].limit++;
    expect(installed.limit).toBe(limit);
    installed.limit+=2;
    expect(build().pools![0].limit).toBe(limit);
    expect(build().family!.variants[0].model.pools![0].limit).toBe(limit);
  }
});

it("distinguishes one processor from all installed processors and the extra charge from the replacement total",()=>{
  expect(solve(plan)).toMatchObject({
    state:"bounded",maximum:1562,terms:[{fixed:0,copies:32,maximum:1562}],
    accepted:{peak:49984,fits:true},rejected:{peak:50016,fits:false,copies:32},probe:{peak:49600,fits:true}
  });
  const one=solve(project(source,pool,{...request,copies:"one"}));
  expect(one).toMatchObject({maximum:19000,rejected:{peak:50001,fixed:31000,copies:1}});
  const add=solve(project(source,pool,{...request,change:"increase"}));
  expect(add).toMatchObject({maximum:562,rejected:{fixed:32000,copies:32},probe:{peak:81600,fits:false}});
  expect(solve(project(source,pool,{...request,path:"north"}))).toMatchObject({maximum:12500,targets:[1,2,3,4]});
  expect(paths(plan.parts)[36]).toBe("west.unit8");
});

it("keeps competing slopes, retains the largest intercept per slope and produces a single realizable witness",()=>{
  // 2 + max(11, 7+x, 6+x, 1+3x) crosses at different values of x.
  const parts=[fixed(-1,2,true),fixed(0,11),fixed(0,7),target(2),fixed(0,6),target(4),
    fixed(0,1),target(6),target(6),target(6)];
  const s=solve({...plan,parts,limit:21});
  expect(s.terms).toEqual([{copies:0,fixed:13,maximum:null},
    {copies:1,fixed:9,maximum:12},{copies:3,fixed:3,maximum:6}]);
  expect(s.rejected).toEqual({amount:7,peak:24,fits:false,copies:3,fixed:3,contributors:[0,6,7,8,9]});
  expect(solve({...plan,parts,limit:12})).toMatchObject({state:"blocked",maximum:null,
    accepted:null,rejected:{amount:0,copies:0,fixed:13,contributors:[0,1]}});
  expect(solve({...plan,parts,limit:13})).toMatchObject({state:"bounded",maximum:3});
});

it("handles a zero allowance, the first non-Int32 charge, and mathematical sums beyond the ABI",()=>{
  const max=MAX_QUANTITY;
  const parts=[fixed(-1,0),target(0)];
  expect(solve({...plan,parts,limit:0})).toMatchObject({maximum:0,accepted:{fits:true},rejected:{amount:1}});
  expect(solve({...plan,parts,limit:max})).toMatchObject({maximum:max,rejected:{amount:max+1,peak:max+1}});
  const sum=solve({...plan,parts:[fixed(-1,max),fixed(0,max),target(0)],limit:max});
  expect(sum).toMatchObject({state:"blocked",rejected:{peak:max*2}});
  expect(()=>project(source,pool,{...request,ask:max+1})).toThrow("whole number");
});

it("withholds a bound on missing declarations except those replaced by a new whole-subsystem contract",()=>{
  const a=assemble(regionalGrid());
  const [grid,backup]=capacity(a);
  const choice={...request,pool:grid.id,path:"zone1"};
  const add=solve(project(a,grid,{...choice,change:"increase"}));
  expect(add).toMatchObject({state:"incomplete",maximum:null,rejected:null,probe:null});
  expect(add.missing.length).toBeGreaterThan(3);
  expect(solve(project(a,grid,{...choice,copies:"one"})).state).toBe("incomplete");
  expect(solve(project(a,grid,choice))).toMatchObject({state:"bounded",maximum:372,accepted:{copies:4}});
  expect(solve(project(a,backup,{...choice,pool:backup.id}))).toMatchObject({
    state:"bounded",maximum:378,accepted:{copies:1,contributors:[1]},rejected:{peak:379}});
});

it("replays the source, coverage, constraints and witnesses instead of trusting a fresh digest over edited fields",async()=>{
  const receipt=await certify(source,request);
  expect(await verify(source,canonicalJson(receipt))).toEqual(receipt);
  const {expected,...fake}=structuredClone(receipt);
  fake.result.rejected!.contributors.pop();
  const forged="fa_"+await sha256Hex(canonicalJson(fake));
  expect(forged).not.toBe(expected);
  await expect(verify(source,JSON.stringify({...fake,expected:forged}))).rejects.toThrow("differs");
  const changed=regions();changed.pools![0].limit++;
  await expect(verify(assemble(changed),JSON.stringify(receipt))).rejects.toThrow("revision");
  await expect(verify(source,"[".repeat(14000)+"]".repeat(14000))).rejects.toThrow("Fabric1");
  await expect(verify(source,"x".repeat(1048577))).rejects.toThrow("1 MiB");
  await expect(verify(source,JSON.stringify({...receipt,plan:{request:{...request,patch:{}}}}))).rejects.toThrow("invalid");
});

it("gives a fleet a compact summary and paged witnesses, bound to the source and question",async()=>{
  expect(await inspect(source,{show:"catalog"})).toMatchObject({total:3,pools:[["power",50000,"W"]]});
  const head=await inspect(source,{request});
  expect(head).toMatchObject({maximum:1562,lines:1,copies:32,rejected:{contributors:32},external_action_authorized:false});
  const {expected}=await certify(source,request);
  expect(await inspect(source,{request,expected,show:"witness"},4,2)).toMatchObject({
    total:32,next:6,items:[{path:"north.unit5",fixed:0,selected:true},{path:"north.unit6"}]});
  expect(await inspect(source,{request,expected,show:"lines"})).toMatchObject({items:[{fixed:0,copies:32,maximum:1562}]});
  await expect(inspect(source,{request,show:"parts"})).rejects.toThrow("expected");
  await expect(inspect(source,{request:{...request,ask:0},expected,show:"parts"})).rejects.toThrow("changed");
  await expect(inspect(source,{request:{...request,path:"north.unknown"}})).rejects.toThrow("installed");
  await expect(inspect(source,{request:{...request,pool:"bogus"}})).rejects.toThrow("resource");
  await expect(inspect(source,{request:{...request,ask:-10}})).rejects.toThrow();
  await expect(inspect(source,{request:{...request,copies:"one",write:true}})).rejects.toThrow();
});

it("matches every concrete load in independent small exhaustive trees including differing exclusive branches",()=>{
  let seed=902141;
  const draw=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
  let checked=0;
  for(let testcase=0;testcase<128;testcase++){
    const parts=[fixed(-1,draw(3),!!draw(2))];
    for(let k=1;k<=6;k++)parts.push(fixed(draw(k),draw(4),!!draw(2)));
    for(let k=0;k<4;k++)parts.push(target(draw(7)));
    const limit=draw(24);
    const study=solve({...plan,parts,limit});
    // Independent oracle. Enumerate each installed amount separately.
    const loads=new Array<number>(parts.length);
    let last:number|null=null;
    for(let n=0;n<=25;n++){
      let peak=0;
      for(let mask=0;mask<16;mask++){
        for(let i=parts.length-1;i>=0;i--){
          const p=parts[i];
          let children=0;
          for(let j=i+1;j<parts.length;j++)if(parts[j].parent===i)
            children=p.exclusive?Math.max(children,loads[j]):children+loads[j];
          loads[i]=p.own!+children+(p.selected&&(mask&(1<<(i-7)))?n:0);
        }
        peak=Math.max(peak,loads[0]);
        checked++;
      }
      expect(Math.max(...study.terms.map(t=>t.fixed+t.copies*n))).toBe(peak);
      if(peak<=limit)last=n;
    }
    expect(study.maximum).toBe(last);
  }
  expect(checked).toBe(53248);
});

it("builds the certificate only from a verified tree of natural-valued charges",async()=>{
  const doc=await certify(source,request);
  const data=ledger(doc);
  const proof=render(data);
  expect(proof.startsWith(readFileSync("kernels/resource/proof/Allowance.lean","utf8"))).toBe(true);
  expect(proof).toContain("Covers system 50000 x ↔ x ≤ 1562");
  expect(proof).not.toContain(request.path);
  expect(await inspect(source,{request,show:"proof",expected:doc.expected})).toMatchObject({
    claim:"tight",source_sha256:await sha256Hex(proof),bytes:new TextEncoder().encode(proof).length});
  expect(await inspect(source,{request,show:"ledger",expected:doc.expected})).toMatchObject({ledger:data});
  expect(()=>render({...data,maximum:1561})).toThrow("boundary");
  expect(()=>render({...data,maximum:1563})).toThrow("boundary");
  expect(()=>render({...data,expected:doc.expected+"\n#eval 1"})).toThrow("ledger");
  expect(()=>render({...data,rows:[[2,0,0,1]]})).toThrow("parent");
  expect(()=>render({...data,rows:[[-1,0,0,0]]})).toThrow("targets");
  expect(()=>render({...data,rows:Array.from({length:34},(_,i)=>[i-1,0,0,1])})).toThrow("deep");
  expect(()=>render({...data,rows:[[-1,-1,0,1]]})).toThrow("ledger");
  const blocked=regions(); blocked.definitions[0].reservations![0].own=50001;
  expect(render(ledger(await certify(assemble(blocked),request)))).toContain("¬ Covers system 50000 x");
  const gap=regions(); delete gap.definitions[0].reservations;
  expect(()=>ledger({ ...doc, result:solve(project(assemble(gap),capacity(assemble(gap))[0],request))})).toThrow("retained");
});

it("draws only the active part of each charge and preserves a tie at a kink",()=>{
  const lines=[{fixed:40,copies:0,maximum:null},{fixed:30,copies:1,maximum:20},
    {fixed:7,copies:2,maximum:21},{fixed:0,copies:3,maximum:16}];
  expect(activeLines(lines).map(t=>[t.from,t.copies])).toEqual([[0,0],[10,1],[15,3]]);
  const result=solve(plan);
  const visible=chart(result,plan.limit);
  expect(visible.path).toMatch(/^M0,144 L600,14$/);
  expect(visible.peak).toBe(visible.upper*32);
  expect(chart(solve({...plan,limit:0}),0).path).not.toMatch(/NaN|Infinity/);
});

it("keeps the portable certificate identical on hosts that disallow WebAssembly",async()=>{
  const before=await certify(source,request);
  vi.resetModules();
  vi.stubGlobal("WebAssembly",undefined);
  try{
    const {certify:recompute}=await import("@/domain/studio/allowance/record");
    expect(await recompute(source,request)).toEqual(before);
  }finally{vi.unstubAllGlobals();vi.resetModules();}
});
