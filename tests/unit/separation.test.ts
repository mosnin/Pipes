import {describe,it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {EXAMPLES,example} from "@/domain/studio/examples";
import {indexStructure} from "@/domain/studio/structure/tree";
import {inspectStructure} from "@/domain/studio/structure/report";
import {analyzeRoutes} from "@/domain/studio/separation/study";
import {separate,verifySeparation,type Line} from "@/domain/studio/separation/flow";
import {exportRoutes,restoreRoutes} from "@/domain/studio/separation/report";

const drive=assemble(example("drive")),x=indexStructure(drive,"influence");
const pair={focus:"shaft",to:"motor"};
const study=analyzeRoutes(x,"",pair);
function trace(id:string,focus:string,to:string,depth=1){
  const index=indexStructure(assemble(example(id)),"influence");
  return analyzeRoutes(index,"",{focus,to,depth});
}

describe("directed wire separation",()=>{
  it("checks every cut and classification in all four-point simple directed graphs",()=>{
    const universe=Array.from({length:12},(_,rank)=>{
      const from=Math.floor(rank/3),k=rank%3;
      return {from,to:k+(k>=from?1:0),rank};
    });
    let checked=0;
    for(let code=0;code<4096;code++){
      const edges=universe.filter(x=>code&(1<<x.rank));
      const cuts=[1,3,5,7].map(mask=>edges.filter(e=>(mask&(1<<e.from))&&!(mask&(1<<e.to))).map(e=>e.rank));
      const size=Math.min(...cuts.map(c=>c.length));
      const opt=cuts.filter(c=>c.length===size);
      const r=separate(4,edges,[0],[3]);
      const valid=(c:typeof r.near)=>verifySeparation(edges,[0],[3],r.routes,c);
      if(r.routes.length!==size||!valid(r.near)||!valid(r.far))throw Error("Bad certificate for "+code);
      const assigned=r.pairs.pivots.map(r.pairs.row).reduce((t,r)=>t+r.count,0);
      let matches=0;
      for(const rank of r.never){
        const truth=r.never.filter(b=>b!==rank&&cuts.some(c=>c.length===size+1&&c.includes(rank)&&c.includes(b)));
        if(String(truth)!==String(r.pairs.partners(rank)))throw Error("Bad partners at "+code+"/"+rank);
        matches+=truth.length;
      }
      if(matches!==assigned*2)throw Error("Bad assignment at "+code);
      for(const {rank} of edges){
        const yes=opt.some(c=>c.includes(rank)),no=opt.some(c=>!c.includes(rank));
        const {including,omitting}=r.choose(rank);
        const expected=yes?(no?r.sometimes:r.always):r.never;
        if(!expected.includes(rank)||!!including!==yes||!!omitting!==no||
          including&&(!valid(including)||!including.crossing.includes(rank))||
          omitting&&(!valid(omitting)||omitting.crossing.includes(rank)))throw Error("Bad classification at "+code+"/"+rank);
        checked++;
      }
    }
    expect(checked).toBe(24576);
  },30000);

  it("keeps IDs of parallel, opposite and self wires separate and rejects corrupted bounds",()=>{
    const e:Line[]=[[0,1],[0,1],[1,0],[1,1],[1,2],[1,3]].map(([from,to],rank)=>({from,to,rank}));
    const a=separate(4,e,[0],[2,3]);
    expect(a.near.crossing).toEqual([0,1]);
    expect(a.far.crossing).toEqual([4,5]);
    expect(a.never).toEqual([2,3]);
    expect(a.sometimes).toEqual([0,1,4,5]);
    const check=(paths=a.routes,cut=a.near)=>verifySeparation(e,[0],[2,3],paths,cut);
    expect(check()).toBe(true);
    expect(check([[0,4],[0,5]])).toBe(false);
    expect(check([[0],[1,5]])).toBe(false);
    expect(check([[0,4],[5]])).toBe(false);
    expect(check(undefined,{...a.near,side:[0,2]})).toBe(false);
    expect(check(undefined,{...a.near,crossing:[0,0]})).toBe(false);
    expect(()=>separate(4,e,[0,2],[2,3])).toThrow("separate");
    expect(()=>separate(4,[...e,e[0]],[0],[2])).toThrow("distinct");
    expect(()=>separate(4,[{rank:0,from:0,to:4}],[0],[3])).toThrow("endpoint");
    expect(()=>a.choose(77)).toThrow("active");
  });

  it("supports the full direct fan-out and deep paths without recursive graph traversal",()=>{
    const parallel=Array.from({length:4800},(_,rank)=>({rank,from:0,to:1}));
    const full=separate(2,parallel,[0],[1]);
    expect(full.always).toHaveLength(4800);
    expect(verifySeparation(parallel,[0],[1],full.routes,full.far)).toBe(true);
    const chain=Array.from({length:1599},(_,rank)=>({rank,from:rank,to:rank+1}));
    const single=separate(1600,chain,[0],[1599]);
    expect(single.routes[0]).toHaveLength(1599);
    expect(single.sometimes).toHaveLength(1599);
    expect(single.choose(900).including?.crossing).toEqual([900]);
    expect(single.choose(900).omitting?.crossing).not.toContain(900);
  },15000);

  it("locates exactly where a projected path cannot continue and distinguishes a real detour",()=>{
    const a=trace("research","screen.first","screen.err_a");
    expect(a).toMatchObject({count:0,verdict:"folded"});
    const gap=a.gap!;
    expect(a.index.items[gap.cell].path).toBe("methods");
    expect(gap.entries.map(i=>a.index.items[i].path)).toEqual(["methods.volume"]);
    expect(gap.needed.map(i=>a.index.items[i].path)).toEqual(["methods.miss"]);
    expect(gap.reachable.some(i=>gap.needed.includes(i))).toBe(false);
    expect(trace("research","screen.first","screen.err_a",3)).toMatchObject({count:0,verdict:"disconnected"});
    const b=trace("company","team","sales");
    expect(b).toMatchObject({count:1,verdict:"detour"});
    expect(b.index.items[b.gap!.cell].path).toBe("budget");
    expect(b.analysis.routes[0]).toHaveLength(7);
    expect(trace("company","team","sales",3)).toMatchObject({count:1,verdict:"connected"});
  });

  it("rechecks failures without changing a definition and distinguishes local from outside paths",()=>{
    expect(study).toMatchObject({count:2,analysis:{always:[77]}});
    const off=(omit:number[])=>analyzeRoutes(x,"",{...pair,omit});
    expect(off([77])).toMatchObject({count:1,baseline:2});
    expect(off(study.analysis.near.crossing).count).toBe(0);
    expect(off(study.analysis.far.crossing).count).toBe(0);
    for(const rank of study.analysis.never)expect(off([rank]).count).toBe(2);
    expect(off([4,6]).count).toBe(1);
    const pairs=study.analysis.pairs;
    expect(pairs.partners(4)).toContain(6);
    expect(pairs.partners(6)).toContain(4);
    expect(pairs.pivots.map(pairs.row).reduce((sum,k)=>sum+k.count,0)).toBe(3);
    expect(()=>pairs.partners(77)).toThrow("no minimum");
    expect(study.count).toBe(2);
    expect(()=>off([77,77])).toThrow("distinct");
    expect(()=>analyzeRoutes(x,"motor",pair)).toThrow("inside");
    expect(()=>analyzeRoutes(x,"",{focus:"shaft",to:"shaft.omega"})).toThrow("separate");
    const focus="cooling.pack.coil.temperature",to="cooling.pack.shell.temperature";
    const sub=analyzeRoutes(x,"cooling.pack",{focus,to});
    expect(sub.lines.length).toBeLessThan(study.lines.length);
    expect(sub.view.shown).toContain(sub.from);
    expect(sub.view.shown).toContain(sub.to);
    expect(()=>analyzeRoutes(x,"cooling.pack",{focus,to,omit:[77]})).toThrow("inside");
  });

  it("keeps exact classifications as depth changes for every top-level pair",()=>{
    let total=0,detours=0;
    for(const e of EXAMPLES){
      const index=indexStructure(assemble(e.build()),"influence");
      const top=index.items.filter(n=>n.depth===1&&n.variables);
      for(const first of top)for(const last of top){
        if(first===last)continue;
        const q={focus:first.path,to:last.path};
        const a=analyzeRoutes(index,"",q),b=analyzeRoutes(index,"",{...q,depth:33});
        if(b.gap||a.count!==b.count||String(a.analysis.always)!==String(b.analysis.always))
          throw Error("Unexpected change in "+e.id+"/"+first.path+"/"+last.path);
        if(a.verdict==="detour")detours++;
        total++;
      }
    }
    expect(total).toBeGreaterThanOrEqual(2072);
    expect(detours).toBeGreaterThanOrEqual(5);
  },45000);

  it("recomputes saved paths, cuts, membership and failed wires from the same revision",async()=>{
    const saved=await exportRoutes(study);
    const restore=(q:unknown)=>restoreRoutes(drive,JSON.stringify(q));
    expect(await exportRoutes(await restore(saved))).toEqual(saved);
    expect(saved.external_action_authorized).toBe(false);
    expect(JSON.stringify(saved)).not.toMatch(/equation|initial|series/);
    for(const patch of [{routes:[]},{always:[]},{far:saved.near},{external_action_authorized:true},
      {settings:{...saved.settings,omit:[77]}},{gap:{hop:0}}]){
      await expect(restore({...saved,...patch})).rejects.toThrow("match");
    }
    await expect(restore({...saved,source:"wrong"})).rejects.toThrow("revision");
    await expect(restoreRoutes(drive," ".repeat(2*1024*1024+1))).rejects.toThrow("2 MiB");
  });

  it("pages minimal wire evidence and pins any numeric input to the summary digest",async()=>{
    const ask=async(fields:object={},offset=0)=>JSON.parse(JSON.stringify(
      await inspectStructure(drive,"",{...pair,...fields},offset,1)));
    const {source:expected}=await ask();
    expect(await ask({expected,section:"pairs"})).toMatchObject({items:[{rank:6,count:3,first:4}]});
    expect(await ask({expected,section:"partners",rank:6},2)).toMatchObject({total:3,items:[{rank:11}]});
    expect(await ask({expected,section:"partners",rank:4})).toMatchObject({total:1,items:[{rank:6}]});
    expect(await ask({expected,omit:[6,11]})).toMatchObject({disjoint:1});
    await expect(ask({section:"partners",rank:6})).rejects.toThrow("Pin");
    await expect(ask({expected,section:"partners",rank:77})).rejects.toThrow("no minimum");
    const next=await ask({expected,section:"routes"},1);
    expect(next).toMatchObject({total:2,items:[{id:1,length:7}]});
    expect(await ask({expected,section:"steps",route:1})).toMatchObject({total:7,next:1});
    const id=(await ask({expected,section:"sometimes"})).items[0].rank;
    for(const section of ["including","omitting"])
      expect(await ask({expected,section,rank:id})).toMatchObject({total:2});
    expect((await ask({expected,omit:[77],section:"omitted"})).items[0].rank).toBe(77);
    await expect(ask({section:"steps",route:0})).rejects.toThrow("Pin");
    await expect(ask({section:"routes",route:0})).rejects.toThrow("route");
    await expect(ask({expected,section:"omitting",rank:77})).rejects.toThrow("No minimum");
    await expect(ask({expected,section:"steps",route:3})).rejects.toThrow("Choose");
    await expect(ask({expected:"fs_"+"0".repeat(64)})).rejects.toThrow("changed");
  });
});
