// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {twinYards} from "@/domain/studio/examples/twin-yards";
import {constant,measure} from "@/domain/studio/examples/helpers";
import {prepare} from "@/domain/studio/scale/plan";
import {inspect,save} from "@/domain/studio/scale/agent";
import {pack,reopen,repriced,study,witness} from "@/domain/studio/scale/receipt";
import {add,count,empty,joinTables,plus} from "@/domain/studio/scale/fold";
import {invest} from "@/domain/studio/scale/budget";
import {releaseId} from "@/domain/studio/release";

const a=assemble(regionalGrid());
const config={budget:20};
const all=study(a,config);

it("counts every installation beyond safe integer indices using both pool operators",async()=>{
  const r=await all;
  expect(r.quote).toMatchObject({models:1,copies:12,groups:5,instances:24,replays:36,signals:48});
  expect(r.engine).toBe("pion-wasm");
  expect(r.root).toMatchObject({selected:"4738381338321616896",states:145,eligible:"531441000000000000",
    unknown:{count:"0"},fit:{count:"423447983103861099",first:"0"},
    local:{count:"4206940338321616896",first:"7"},peak:[1572,393]});
  expect(r.baseline.count).toBe("245525892257859057");
  expect(r.investment?.selected).toEqual({limits:[1497,388],fit:r.root.fit.count,cost:19});
  expect(r.investment?.frontier.map(v=>v.cost)).toEqual([0,4,5,9,10,14,19]);
  expect(r.groups.filter(v=>v.model===0)).toHaveLength(12);
  const first=await witness(a,r,r.root.held.first!);
  expect(first.flag).toBe("held");
  expect(first.pools.map(t=>t.margin)).toEqual([60,-5]);
  expect((await witness(a,r,r.root.local.first!)).issue).toContain("zone4.site3.demand");
  const last=await witness(a,r,"4738381338321616895");
  expect(last.installed.every(d=>d.load===5)).toBe(true);
  await expect(witness(a,r,"4738381338321616896")).rejects.toThrow();
},30000);

it("only splits pure containment and never merges different effective copies",()=>{
  const v=regionalGrid(2,1);
  const zone=v.definitions.find(d=>d.id==="region")!;
  const left=zone.parts[0];
  if(left.kind!=="system")throw Error();
  left.settings={"site1.alpha.one.gain":3};
  expect(prepare(assemble(v)).quote).toMatchObject({models:2,replays:72});
  const c=regionalGrid(2,1),root=c.definitions.find(d=>d.id==="region")!;
  root.parts.push(constant("floor","Reserve",2));
  root.measures.push(measure("Global check","floor","maximum",{max:1}));
  expect(()=>prepare(assemble(c))).toThrow(/coupled block/);
  const b=regionalGrid(4,3),whole=assemble(b);
  expect(()=>prepare(whole,{prices:{grid:1}})).toThrow();
  expect(()=>prepare(whole,{budget:0,limits:{grid:1400}})).toThrow();
  expect(()=>prepare(whole,{observed:{"zone1.no.signal":2}})).toThrow();
  expect(()=>prepare(whole,{limits:{other:1}})).toThrow();
  expect(()=>prepare(whole,{budget:NaN})).toThrow();
});

it("preserves original mixed-radix ids when narrowing an observation",async()=>{
  const r=await study(a,{observed:{"zone4.site3.alpha.east.load":19,
    "zone4.site3.beta.east.load":19,"zone4.site3.beta.west.load":9,"zone4.site3.alpha.west.load":9}});
  expect(BigInt(r.root.selected)).toBe(4n*36n**11n);
  expect(r.root.local.first).toBe("7");
  await expect(witness(a,r,"2")).rejects.toThrow(/outside/);
  const s=await study(a,{observed:{"zone1.site1.alpha.east.load":100}});
  expect(s.result).toBe("outside");
  expect(s.root.selected).toBe("0");
  expect(s.root.fit).toEqual({count:"0"});
  const t=assemble(twinYards());
  const exact=await study(t,{observed:{"alpha.east.load":14,"alpha.west.load":9,"beta.east.load":14,"beta.west.load":9}});
  expect(exact.result).toBe("within");
  expect(exact.root.fit).toEqual({count:"1",first:"0"});
},30000);

it("recomputes a portable joint study and binds design changes to an unfiltered report",async()=>{
  const r=await all, file=pack(a,r);
  const changed=JSON.parse(file);
  changed.report.root.fit.count="1";
  await expect(reopen(JSON.stringify(changed))).rejects.toThrow(/match/);
  expect((await reopen(file)).report).toEqual(r);
  const book=repriced(a,r);
  expect(a.book.pools?.map(t=>t.limit)).toEqual([1488,378]);
  expect(book.pools?.map(t=>t.limit)).toEqual([1497,388]);
  const patch={request:config,expected:r.expected,checked:await releaseId(book)};
  expect(await save(a,patch)).toEqual(book);
  await expect(save(a,{...patch,request:{budget:21}})).rejects.toThrow(/Recheck/);
  await expect(save(a,{...patch,checked:await releaseId(a.book)})).rejects.toThrow(/changed/);
  const observed={...config,observed:{"zone1.site1.alpha.east.load":14}};
  const restricted=await study(a,observed);
  expect(()=>repriced(a,restricted)).toThrow(/all loads/);
  await expect(inspect(a,{show:"signals"})).rejects.toThrow();
},30000);

it("distinguishes unknown trials from coincident local and resource failures",()=>{
  const budget={stored:0,pairs:0};
  function trial(){
    const t=empty(3n);
    for(const [i,k] of (["local","usable","unknown"] as const).entries()){
      const hit={n:1n,first:BigInt(i)};
      t[k]=plus(t[k],hit);
      t.all=plus(t.all,hit);
      if(k==="usable")add(t,[1,2],hit,budget);
    }
    return t;
  }
  const q=joinTables([trial(),trial(),trial()],[5,1],[false,true],budget);
  expect(q.width).toBe(27n);
  expect(q.unknown).toEqual({n:19n,first:2n});
  expect(q.local).toEqual({n:7n,first:0n});
  expect(count(q,[8,3]).fits).toEqual({n:1n,first:13n});
  expect(count(q,[7,2]).single).toEqual([0n,0n]);
  expect(count(q,[7,2]).held.n).toBe(1n);
  expect(()=>joinTables([trial(),trial()],[0,0],[true,true],{stored:0,pairs:1_500_000})).toThrow(/work/);
});

it("charges each unit once and finds the best count at every integer budget",()=>{
  let seed=1982;
  function random(k:number){seed=Math.imul(1664525,seed)+1013904223>>>0;return seed%k;}
  const base=prepare(assemble(regionalGrid(1,1)));
  for(let k=0;k<80;k++){
    const p=1+random(4),q=1+random(4),budget=10+random(18);
    const t=empty(30n);
    for(let i=0;i<30;i++)add(t,[120+random(10),123+random(10)],{n:1n,first:BigInt(i)},{stored:0,pairs:0});
    const r=invest(t,{...base,request:{budget,prices:{grid:p,reserve:q}}})!;
    const data=[...t.buckets.values()];
    const best=Array<bigint>(budget+1).fill(0n);
    for(let i=0;p*i<=budget;i++)for(let j=0;p*i+q*j<=budget;j++){
      const v=data.reduce((n,b)=>n+(b.values[0]<=124+i&&b.values[1]<=126+j?b.n:0n),0n);
      const price=p*i+q*j;
      if(v>best[price])best[price]=v;
    }
    let prior=-1n;
    const expected=[];
    for(const [price,matches] of best.entries())if(matches>prior){
      prior=matches;expected.push([price,String(matches)]);
    }
    expect(r.frontier.map(s=>[s.cost,s.fit])).toEqual(expected);
  }
});
