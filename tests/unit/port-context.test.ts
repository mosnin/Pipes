// @vitest-environment node
import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {book,mount,component,output,constant} from "@/domain/studio/examples/helpers";
import {indexStructure} from "@/domain/studio/structure/tree";
import {checkBarrier,never,thresholds,trail,type Graph} from "@/domain/studio/ports/reach";
import {meets,studyPorts,type Request} from "@/domain/studio/ports/study";

const water=()=>indexStructure(assemble(example("water")),"influence");
const selected={focus:"delivery",fromPort:"depth",toPort:"stored",rules:[
  {from:"depth",to:"stored",expect:"no-return" as const}]};
describe("Installed port context",()=>{
  it("finds a return through the dispatch controller only on the second installation",()=>{
    const index=water();
    const v=studyPorts(index,"",selected);
    expect(v.summary).toMatchObject({ports:4,quantities:2,external:13,both:3,internal:0,none:0,level:1,
      outsideSteps:5,insideSteps:0,copies:2,different:1,status:"fail",complete:true});
    expect(v.copies.map(c=>[c.part.path,c.pair.level,c.status])).toEqual([["source",null,"pass"],["delivery",1,"fail"]]);
    expect(v.trace?.outer.steps.map(e=>e.phase)).toEqual(["exit","outside","outside","outside","return"]);
    expect(v.trace?.outer.steps.map(e=>e.rank)).toEqual([25,6,7,26,21]);
    expect(v.trace?.outer).toMatchObject({excursions:1,limit:"",nearer:0});
    const isolated=studyPorts(index,"delivery",selected);
    expect(isolated.summary).toMatchObject({internal:3,external:0,both:0,none:13,level:null,status:"pass",copies:1});
    expect(meets(v.selected.pair,"through")).toBe("pass");
    expect(meets(v.selected.pair,"inside")).toBe("fail");
    expect(meets(v.selected.pair,"either")).toBe("pass");
    expect(meets(v.selected.pair,"neither")).toBe("fail");
  });
  it("distinguishes returns via a drive from those needing the entire assembly",()=>{
    const x=indexStructure(assemble(example("transfers")),"influence");
    const selection={focus:"primary.motor.armature",fromPort:"voltage",toPort:"emf"};
    const v=studyPorts(x,"",selection);
    expect(v.summary).toMatchObject({level:3,nearest:"",copies:2});
    expect(v.trace!.outer.nearer).toBeGreaterThan(0);
    expect(v.net.chain.map(n=>n.path)).toEqual([selection.focus,"primary.motor","primary",""]);
    expect(studyPorts(x,"primary",selection).summary.level).toBeNull();
    expect(studyPorts(x,"primary",{...selection,toPort:"current"}).summary).toMatchObject({level:2,nearest:"primary"});
    expect(v.trace!.outer.steps.at(-1)?.to).toBe(v.to.effective);
  });
  it("redirects material to a transitive owner and marks a truncated connection unknown",()=>{
    const x=indexStructure(assemble(example("grid")),"influence");
    const p:Request={focus:"north.clinic",fromPort:"charge",toPort:"level",rules:[
      {from:"charge",to:"level",expect:"through"},{from:"charge",to:"draw",expect:"same"},
      {from:"draw",to:"level",expect:"separate"}]};
    const a=studyPorts(x,"",p);
    expect(a.from).toMatchObject({declared:"north.clinic.energy",owner:"energy",effective:"energy",local:false});
    expect(a.to).toMatchObject({effective:"north.clinic.energy",local:true});
    expect(a.selected.verdicts).toEqual(["pass","pass","pass"]);
    expect(a.trace?.outer.steps.at(-1)?.to).toBe(a.to.effective);
    const b=studyPorts(x,"north",p);
    expect(b.summary).toMatchObject({redirected:2,selected:"outside",status:"unknown",outside:12});
    expect(b.selected.verdicts).toEqual(["unknown","pass","pass"]);
    expect(meets(b.selected.pair,"neither")).toBe("unknown");
    expect(b.trace).toBeUndefined();
  });
  it("paginates large families without inferring a connection from a shared binding or endorsing a partial pass",()=>{
    const meter=component("meter","Meter","No edges",[constant("val","Rate",1)],[],
      [output("rate","Read","val"),output("copy","Read","val")]);
    const line=component("line","Line","Many meters",Array.from({length:46},(_,i)=>mount("p"+i,"Meter","meter")));
    const x=indexStructure(assemble(book(5,1,"s",line,meter)));
    const setup:Request={focus:"p45",fromPort:"rate",toPort:"copy",rules:[
      {from:"copy",to:"rate",expect:"same"},{from:"rate",to:"copy",expect:"neither"}]};
    const a=studyPorts(x,"",setup);
    expect(a.summary).toMatchObject({quantities:1,none:4,nextCopy:32,copies:46,checked:32,status:"partial",pageStatus:"pass"});
    expect(a.selected.pair).toMatchObject({same:true,level:null,inside:false});
    expect(studyPorts(x,"",{...setup,first:32}).summary).toMatchObject({checked:14,nextCopy:null,status:"partial"});
    expect(()=>studyPorts(x,"",{...setup,first:46})).toThrow(/page/);
  });
  it("rejects an absent interface, stale choices and repeated requirements",()=>{
    const index=water();
    expect(()=>studyPorts(index,"source",selected)).toThrow(/within/);
    expect(()=>studyPorts(index,"",{focus:"delivery.level"})).toThrow(/system/);
    expect(()=>studyPorts(index,"",{...selected,toPort:"wrong"})).toThrow(/port IDs/);
    expect(()=>studyPorts(index,"",{...selected,rules:[...selected.rules,...selected.rules]})).toThrow(/once/);
    expect(()=>studyPorts(index,"",{...selected,rules:Array(65).fill(selected.rules[0])})).toThrow(/64/);
  });
});

it("checks cut closure separately, including first edges, outside layers and repeated visits",()=>{
  const g:Graph={size:3,levels:3,adj:[[{to:1,rank:1,level:0}],
    [{to:0,rank:2,level:1},{to:2,rank:3,level:2}],[]]};
  const reached=trail(g,0,2,true,1).states;
  expect(reached).toEqual([1,3,4]);
  expect(checkBarrier(g,0,2,true,1,reached)).toBe(true);
  for(const wrong of [[],[1],[1,3],[1,4],[1,3,4,5],[1,3,4,4],[1,3,4,12]]){
    expect(checkBarrier(g,0,2,true,1,wrong)).toBe(false);
  }
  expect(checkBarrier(g,0,2,true,2,reached)).toBe(false);
  expect(checkBarrier(g,0,0,false,0,[1])).toBe(true);
  expect(checkBarrier(g,0,0,true,1,reached)).toBe(false);
});

// Independent oracle: for each cap rebuild the full layered distance
// matrix, without identity on the diagonal. Minimize hops before
// looking at the next wider ancestor. Include loops and parallel arcs.
function distances(g:Graph,cap:number){
  const n=g.size;
  const a=Array.from({length:2*n},()=>Array<number>(2*n).fill(Infinity));
  for(let i=0;i<n;i++)for(const e of g.adj[i])if(e.level<=cap){
    a[i][e.to+(e.level?n:0)]=1;
    a[i+n][e.to+n]=1;
  }
  for(let k=0;k<2*n;k++)for(const row of a)for(let j=0;j<2*n;j++)row[j]=Math.min(row[j],row[k]+a[k][j]);
  return a;
}
it("agrees with all-pairs distances at every ancestor for random directed multigraphs",()=>{
  let seed=4108;
  const draw=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n);};
  let cells=0;
  for(let sample=0;sample<120;sample++){
    const size=1+draw(7),levels=1+draw(5);
    const graph:Graph={size,levels,adj:Array.from({length:size},()=>[])};
    for(let rank=draw(1+size*4);rank>0;rank--)graph.adj[draw(size)].push({to:draw(size),rank,level:draw(levels)});
    const oracle=Array.from({length:levels},(_,k)=>distances(graph,k));
    for(let u=0;u<size;u++){
      const labels=thresholds(graph,u);
      for(let v=0;v<2*size;v++){
        const k=oracle.findIndex(a=>Number.isFinite(a[u][v]));
        const best=k<0?levels-1:k;
        const route=trail(graph,u,v%size,v>=size,best);
        if(labels[v]!== (k<0?never:k)||route.ranks.length!==(k<0?0:oracle[k][u][v]))
          throw Error(JSON.stringify({sample,u,v,k,route,graph}));
        cells++;
      }
    }
  }
  expect(cells).toBeGreaterThan(3800);
});
