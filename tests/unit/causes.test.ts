import {describe, expect, it} from "vitest";
import {checkWitnesses, minimizeCauses, type Scenario} from "@/domain/studio/separation/minimize";

import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {indexStructure} from "@/domain/studio/structure/tree";
import {inspectStructure} from "@/domain/studio/structure/report";
import {analyzeRoutes} from "@/domain/studio/separation/study";
import {analyzeCauses} from "@/domain/studio/separation/causes";
import {exportCauses, restoreCauses} from "@/domain/studio/separation/cause-report";

const a = assemble(example("transfers")), index = indexStructure(a,"influence");
const focus = {focus:"primary",to:"loss"};
const r = analyzeRoutes(index,"",focus);
const custom = {mode:"custom" as const,events:[
  {name:"Cabinet",wires:[171,172],cost:8},
  {name:"Left",wires:[171],cost:5},
  {name:"Right",wires:[172],cost:4}
]};

describe("shared sources across installed systems",()=>{
  it("finds two distinct installed losses and one shared design defect",()=>{
    const x = analyzeCauses(r,{mode:"source"}), y = analyzeCauses(r,{mode:"definition"});
    expect(x.summary).toMatchObject({disjoint:2,lower:2,upper:2,proof:"packing"});
    expect(analyzeCauses(r,{mode:"system"}).summary.lower).toBe(2);
    expect(y.summary).toMatchObject({disjoint:2,lower:1,upper:1,affected:4});
    expect(y.result.selected.map(i=>y.events[i].name)).toEqual(["armature.loss"]);
    expect(analyzeRoutes(index,"",{...focus,omit:y.result.removed}).count).toBe(0);
    const protectedDesign = analyzeCauses(r,{mode:"definition",excluded:y.result.selected});
    expect(protectedDesign.result).toMatchObject({status:"immune",survivor:[171]});
    expect(r.count).toBe(2);
  });
  it("recalculates an overlapping custom set across exclusions and existing outages",()=>{
    const c = analyzeCauses(r,custom);
    expect(c.result).toMatchObject({lower:8,upper:8,selected:[0],removed:[171,172]});
    expect(c.used).toEqual([8,5,3]);
    expect(analyzeCauses(r,{...custom,excluded:[0]}).result).toMatchObject({lower:9,upper:9,selected:[1,2]});
    const partial = analyzeCauses(r,{...custom,excluded:[0],probes:2});
    expect(partial.result).toMatchObject({selected:[1,2],upper:9,status:"bounded"});
    const left = analyzeRoutes(index,"",{...focus,omit:[172]});
    expect(analyzeCauses(left,custom).result).toMatchObject({lower:5,upper:5,selected:[1],removed:[171]});
    const cut = analyzeRoutes(index,"",{...focus,omit:[171,172]});
    expect(analyzeCauses(cut,custom).result).toMatchObject({status:"already",lower:0,upper:0});
  });
  it("rejects inconsistent membership, prices and exclusion IDs",()=>{
    for (const patch of [{name:"  "},{name:"Right"},{name:"Disguised\u202e text"},{cost:0},{cost:1.5},{cost:1e7},
      {wires:[]},{wires:[171,171]},{wires:[374]}])
      expect(()=>analyzeCauses(r,{...custom,events:[{...custom.events[0],...patch},...custom.events.slice(1)]})).toThrow();
    for (const excluded of [[0,0],[3]]) expect(()=>analyzeCauses(r,{...custom,excluded})).toThrow();
    expect(()=>analyzeCauses(r,{...custom,mode:"source"})).toThrow();
  });
  it("replays files against a pinned revision, rejects altered evidence and stale pages",async()=>{
    const c = analyzeCauses(r,custom), file = await exportCauses(c);
    expect((await restoreCauses(a,JSON.stringify(file))).result).toEqual(c.result);
    for(const d of [{...file,result:{...file.result,lower:1}},{...file,external_action_authorized:true},{...file,source:"bad"}])
      await expect(restoreCauses(a,JSON.stringify(d))).rejects.toThrow();
    const ask = (fields:object,offset=0)=>inspectStructure(a,"",{...focus,causes:custom,expected:file.source,...fields},offset,1);
    const page = await ask({});
    if(!("study" in page)) throw Error("Missing study");
    const expectedStudy = page.study;
    expect(await ask({expectedStudy,section:"events"},1)).toMatchObject({total:3,next:2,items:[{id:1,name:"Left",load:5}]});
    expect(await ask({expectedStudy,section:"selection"})).toMatchObject({total:1,items:[{name:"Cabinet",cost:8}]});
    expect(await ask({expectedStudy,section:"membership",event:0},1)).toMatchObject({total:2,items:[{rank:172}]});
    expect(await ask({expectedStudy,section:"loads"})).toMatchObject({total:2,items:[{weight:5}]});
    expect(await ask({expectedStudy,section:"trace",charge:1})).toMatchObject({items:[{rank:168}]});
    expect(await ask({expectedStudy,section:"impact"})).toMatchObject({total:2,items:[{rank:171}]});
    for(const bad of [{section:"events"},{expected:undefined},{expectedStudy,section:"membership"},
      {expectedStudy,section:"trace",charge:9},{expectedStudy,causes:{...custom,excluded:[1]}},{expectedStudy,to:"shaft"}])
      await expect(ask(bad)).rejects.toThrow();
  });
});

function exhaustive(s: Scenario) {
  let best = Infinity;
  for (let mask = 0; mask < 2**s.events.length; mask++) {
    const chosen = s.events.filter((_,i) => mask & (1<<i));
    const price = chosen.reduce((c,e) => c+e.cost,0);
    if (price >= best) continue;
    const marked = new Set(chosen.flatMap(e => e.wires));
    const reach = new Set(s.starts);
    for (let i = 0; i < s.size; i++)
      for (const e of s.edges) if (reach.has(e.from) && !marked.has(e.rank)) reach.add(e.to);
    if (!s.ends.some(v => reach.has(v))) best = price;
  }
  return best;
}
const ring: Scenario = {size:2,starts:[0],ends:[1],
  edges:[0,1,2].map(i => ({from:0,to:1,rank:10+i})),
  events:[0,1,2].map(i => ({name:"Line "+i,cost:1,wires:[10+i,10+(i+1)%3]}))};

describe("overlapping cause separation",()=>{
  it("distinguishes an integer optimum from a valid packing with a gap",()=>{
    const r = minimizeCauses(ring);
    expect(r).toMatchObject({proof:"search",lower:2,upper:2,status:"optimal"});
    expect(r.charges).toHaveLength(1);
    expect(r.branches).toBeGreaterThan(0);
    expect(checkWitnesses(ring,r)).toBe(true);
    expect(checkWitnesses(ring,{...r,proof:"packing"})).toBe(false);
    expect(checkWitnesses(ring,{...r,removed:[10,11]})).toBe(false);
    expect(checkWitnesses(ring,{...r,charges:[...r.charges,...r.charges]})).toBe(false);
    expect(checkWitnesses(ring,{...r,selected:[0,0]})).toBe(false);
    expect(checkWitnesses(ring,{...r,charges:[{weight:1,path:[10,11]}]})).toBe(false);
    const partial = minimizeCauses(ring,3);
    expect(partial).toMatchObject({proof:"range",lower:1,upper:3,status:"bounded",probes:3});
  });
  it("counts a repeated cause once per route and skips untouched routes",()=>{
    const chain = {...ring,size:4,ends:[3],edges:ring.edges.map((e,i)=>({...e,from:i,to:i+1})),
      events:[{name:"Flood",cost:45,wires:[10,12]},{name:"Wind",cost:81,wires:[11,12]}]};
    const r = minimizeCauses(chain);
    expect(r).toMatchObject({status:"optimal",proof:"packing",lower:45,upper:45,
      charges:[{weight:45,path:[10,11,12]}],selected:[0],removed:[10,12]});
    expect(checkWitnesses(chain,r)).toBe(true);
    const open = {...ring,events:ring.events.slice(0,1)};
    const u = minimizeCauses(open);
    expect(u).toMatchObject({status:"immune",survivor:[12],lower:null,upper:null});
    expect(checkWitnesses(open,u)).toBe(true);
    expect(checkWitnesses(open,{...u,survivor:[10]})).toBe(false);
    const empty = {...open,edges:[], events:[]};
    expect(minimizeCauses(empty).status).toBe("already");
    expect(checkWitnesses(empty,minimizeCauses(empty))).toBe(true);
  });
  it("never joins ports even when a label spans disconnected components",()=>{
    const s: Scenario = {size:4,starts:[0],ends:[3],edges:[{rank:0,from:0,to:1},{rank:1,from:2,to:3}],
      events:[{name:"One shared part",cost:2,wires:[0,1]}]};
    expect(minimizeCauses(s).status).toBe("already");
    expect(()=>minimizeCauses({...s,events:[{...s.events[0],wires:[0,1,0]}]})).toThrow();
    expect(()=>minimizeCauses({...s,events:[{...s.events[0],wires:[0,2]}]})).toThrow();
    expect(()=>minimizeCauses({...s,events:[{...s.events[0],cost:0.25}]})).toThrow();
    expect(()=>minimizeCauses(s,1)).toThrow();
  });
  it("matches exhaustive subsets with parallel arcs, returns, multiple terminals, private and omitted causes",()=>{
    let seed = 13783;
    const rnd = (n: number) => { seed = Math.imul(seed,1664525)+1013904223>>>0; return Math.floor(n*seed/4294967296); };
    let branched = 0, early = 0;
    for (let trial = 0; trial < 450; trial++) {
      const size = 4+rnd(6), count = 1+rnd(9);
      const edges = Array.from({length:4+rnd(18)},(_,i)=>({rank:i*5+1,from:rnd(size),to:rnd(size)}));
      const s = {size,starts:rnd(2)?[0]:[0,1],ends:rnd(2)?[size-1]:[size-2,size-1],edges,
        events:Array.from({length:count},(_,i)=>({name:"C"+i,cost:1+rnd(9),
          wires:edges.filter(()=>rnd(8)<3).map(e=>e.rank)}))};
      const cost = exhaustive(s);
      const full = minimizeCauses(s);
      expect(checkWitnesses(s,full)).toBe(true);
      expect(full.upper ?? Infinity).toBe(cost);
      expect(full.lower).toBe(full.upper);
      branched += +(full.branches > 0);
      for(let j = 2; j <= full.probes; j++) {
        const r = minimizeCauses(s,j);
        expect(checkWitnesses(s,r)).toBe(true);
        expect(r.probes).toBeLessThanOrEqual(j);
        expect(r.lower ?? Infinity).toBeLessThanOrEqual(cost);
        expect(r.upper ?? Infinity).toBeGreaterThanOrEqual(cost);
        early += +(r.status === "bounded");
      }
    }
    expect(branched).toBeGreaterThan(5);
    expect(early).toBeGreaterThan(80);
  });
});
