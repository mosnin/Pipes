// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {resolve} from "@/domain/studio/modes/compile";
import {compile,assignments,type Driver} from "@/domain/studio/scale/drivers";
import {prepare} from "@/domain/studio/scale/plan";
import {pack,reopen,repriced,study,witness} from "@/domain/studio/scale/receipt";
import {inspect,save} from "@/domain/studio/scale/agent";
import {coupled} from "@/domain/studio/scale/couple";
import {add,plus} from "@/domain/studio/scale/fold";

const a=assemble(regionalGrid()),units=resolve(a);
const shift=["day","day","night","night","night","night"];
const demand=["low","high","high","low","low","high"];
const tie=(id:string,states:string[],start=0,end=24):Driver=>({
  id,members:units.slice(start,end).map(({path})=>({path,states}))
});
const drivers=[tie("shift",shift),...Array.from({length:4},(_,i)=>tie("district"+(i+1),demand,6*i,6*i+6))];
const request={drivers,budget:20};
const all=study(a,request);

it("eliminates closed labels at the district boundary and retains the last overload at its original id",async()=>{
  const s=await all;
  expect(s.root).toMatchObject({selected:"268435472",eligible:"17850626",local:{count:"250584846",first:"9331"},
    fit:{count:"17850625",first:"0"},held:{count:"1",first:"4738381338321616895"}});
  expect(s.coupling).toMatchObject({before:"4738381338321616896",peak:4});
  expect(s.coupling!.census.find(t=>t.path==="zone2")).toMatchObject({active:["shift"],slices:2});
  expect(s.coupling!.census.at(-1)).toMatchObject({active:[],slices:1});
  expect(s.investment!.selected.cost).toBe(0);
  const end=await witness(a,s,s.root.held.first!);
  expect(end.flag).toBe("held");
  expect(end.installed.every(row=>row.load===5)).toBe(true);
  expect(end.conditions?.map(v=>v.state)).toEqual(["night","high","high","high","high"]);
  expect((await witness(a,s,"9331")).flag).toBe("local");
  await expect(witness(a,s,"1")).rejects.toThrow(/district4/);
  await expect(witness(a,s,"2")).rejects.toThrow(/shift/);
  expect(()=>repriced(a,s)).toThrow(/shared conditions/);
  const file=pack(a,s),f=JSON.parse(file);
  expect((await reopen(file)).report.expected).toBe(s.expected);
  f.report.coupling.census.at(-1).here="0";
  await expect(reopen(JSON.stringify(f))).rejects.toThrow(/counts/);
},60000);

it("composes a common state, observations, a budget and a compact pinned report",async()=>{
  const stated=[{...drivers[0],state:"day"},...drivers.slice(1)];
  const fixed=await study(a,{drivers:stated});
  expect(fixed.root).toMatchObject({selected:"16",eligible:"1",fit:{count:"1"}});
  const path=units[0].path+".east.load";
  const filtered=await study(a,{drivers:stated,observed:{[path]:35}});
  expect(filtered.root.selected).toBe("0");
  expect(filtered.result).toBe("outside");
  const first=await inspect(a,{show:"installations"},0,2);
  expect(first).toMatchObject({total:24,next:2,items:units.slice(0,2).map(u=>[u.path,u.definition,6])});
  const one={drivers:[drivers[0]],budget:20};
  const report=await study(a,one);
  expect(report.investment?.selected).toEqual({limits:[1492,393],cost:19,fit:"19126066983185"});
  expect(report.root.selected).toBe(String(4n**24n+2n**24n));
  const expected=report.expected;
  expect(await inspect(a,{request:one})).toMatchObject({expected,before:report.quote.total,drivers:1});
  expect(await inspect(a,{show:"drivers",request:one,expected},0,1)).toMatchObject({total:17,peak:2,next:1});
  expect(await inspect(a,{show:"replay",request:one,expected,id:"0"})).toMatchObject({conditions:[["shift","day"]]});
  await expect(inspect(a,{show:"preview",expected,request:one})).rejects.toThrow(/shared conditions/);
  await expect(save(a,{request:one,expected,checked:report.source})).rejects.toThrow(/shared conditions/);
  await expect(inspect(a,{show:"drivers",expected,request})).rejects.toThrow(/changed/);
  await expect(inspect(a,{show:"installations",request})).rejects.toThrow();
},60000);

it("expands compact scope selectors to the same checked report and fails on unexpected membership",async()=>{
  const selectors=[{id:"shift",definition:"yard",states:shift,count:24},
    ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:demand}))];
  const compact=await study(a,{selectors,budget:20});
  expect(compact).toEqual(await all);
  expect(JSON.stringify(selectors).length*4).toBeLessThan(JSON.stringify(drivers).length);
  expect(()=>prepare(a,{selectors,drivers})).toThrow(/selectors/);
  expect(()=>prepare(a,{selectors:[{...selectors[1],under:"zone",count:6}]})).toThrow(/Found 0/);
  expect(()=>prepare(a,{selectors:[{...selectors[1],count:5}]})).toThrow(/Found 6/);
  expect(()=>prepare(a,{selectors:[{...selectors[1],definition:"rack"}]})).toThrow();
  const fixed=await study(a,{selectors:[{...selectors[0],state:"night"}]});
  expect(fixed.root.selected).toBe(String(4n**24n));
},30000);

it("rejects undeclared placements, duplicate ids, missing load labels and inconsistent state alphabets",()=>{
  const x=tie("shift",shift,0,2);
  const [u,v]=x.members;
  const bad=[
    [],[x,x],[{...x,state:"other"}],[{...x,members:[u]}],[{...x,members:[u,u]}],
    [{...x,members:[u,{...v,path:"zone4.site3.neither"}]}],[{...x,members:[u,{...v,states:demand}]}],
    [{...x,members:[u,{...v,states:shift.slice(1)}]}],[tie("same",Array(6).fill("single"))],
    Array.from({length:11},(_,i)=>tie("axis"+i,demand))
  ];
  for(const d of bad)expect(()=>prepare(a,{drivers:d})).toThrow();
  const ten=compile(units,Array.from({length:10},(_,i)=>tie("axis"+i,demand)));
  const key=assignments(units.map(t=>t.path),ten);
  expect(key.code(units.map(()=>0))).toBe(2*((8**10-1)/7));
  expect(key.code(units.map((_,i)=>i%2))).toBe(-1);
});

it("matches exhaustive selection on overlapping constraints with unequal alphabets per axis and mixed failures",()=>{
  const small=units.slice(0,4);
  const widths=small.map(()=>6n);
  const bound=[tie("shift",shift,0,3),tie("profile",demand,1,4)];
  bound[0].members[2].states=["day","night","day","night","night","day"];
  bound.push(tie("teams",["a","b","c","c","d","a"],2,4));
  const budget={stored:0,pairs:0};
  const base={name:"Unit",id:"unit",amount:[1,2],exclusive:[false,true]};
  const rules=compile(small,bound);
  const {table,coupling}=coupled(rules,{...base,path:"",total:6n**4n,
    children:small.map(({path},i)=>({...base,path,total:widths[i],children:[],paths:[path],factor:i}))},
    budget,(b,accept)=>{
      for(let x=0;x<6;x++){
        const t=accept([x]);
        if(!t)continue;
        const hit={n:1n,first:BigInt(x)};
        t.all=plus(t.all,hit);
        const k=x===1&&b.factor===3?"unknown":x===2?"local":"usable";
        t[k]=plus(t[k],hit);
        if(k==="usable")add(t,[x,x],hit,budget);
      }
    },()=>{});
  const positions=new Map(small.map(({path},i)=>[path,i]));
  const selected=new Map<string,number[]>();
  for(let id=0;id<1296;id++){
    const digits=[216,36,6,1].map(base=>Math.floor(id/base)%6);
    if(!bound.every(d=>new Set(d.members.map(m=>m.states[digits[positions.get(m.path)!]])).size===1))continue;
    const bucket=digits[3]===1?"unknown":digits.includes(2)?"local":
      [1+digits.reduce((n,x)=>n+x,0),2+Math.max(...digits)].join(",");
    selected.set(bucket,[...selected.get(bucket)??[],id]);
  }
  const expectCount=(key:string)=>{
    const list=selected.get(key)??[];
    return {n:BigInt(list.length),first:list.length?BigInt(list[0]):undefined};
  };
  expect(coupling.before).toBe("1296");
  expect(table.all.n).toBe(BigInt([...selected.values()].flat().length));
  expect(table.unknown).toEqual(expectCount("unknown"));
  expect(table.local).toEqual(expectCount("local"));
  expect([...table.buckets.keys()].sort()).toEqual([...selected.keys()].filter(k=>k.includes(",")).sort());
  for(const [key,b] of table.buckets)expect(b).toMatchObject(expectCount(key));
});
