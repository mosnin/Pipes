import {describe,it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {indexStructure} from "@/domain/studio/structure/tree";
import {analyzeRoutes,endpoints} from "@/domain/studio/separation/study";
import {analyzeCauses} from "@/domain/studio/separation/causes";
import {type Problem,type Plan,type Control,planProtection,validObstacle} from "@/domain/studio/separation/protect";
import {twinSupply} from "@/domain/studio/separation/twins";

const full={probes:8192,branches:4096};
const index=indexStructure(assemble(example("transfers")),"influence");
const route=analyzeRoutes(index,"",{focus:"primary",to:"loss"});
function twin():Problem{
  const {causes,protection}=twinSupply;
  const events=analyzeCauses(route,causes).events;
  const duties=[{starts:route.starts,ends:route.ends,tolerance:protection.tolerance},
    ...protection.also.map(({focus,to,tolerance})=>{const {starts,ends}=endpoints(index,"",focus,to);return {starts,ends,tolerance};})];
  return {size:index.items.length,events,edges:route.edges,duties,controls:protection.controls.map(c=>
    ({...c,events:c.events??[],wires:c.wires??[],state:"available"}))};
}

// Enumerate all plans and loss sets. Recompute reachability directly by
// propagation, without the searcher's graph, branch rules or loss oracle.
function powerset<T>(items:T[]){
  return Array.from({length:2**items.length},(_,mask)=>items.flatMap((_,i)=>(mask>>i)&1?[i]:[]));
}
function risk(p:Problem,plan:number[]){
  const best=p.duties.map(()=>Infinity);
  for(const subset of powerset(p.events)){
    if(subset.some(i=>plan.some(h=>p.controls[h].events.includes(i))))continue;
    const cost=subset.reduce((n,i)=>n+p.events[i].cost,0);
    const intact=p.edges.filter(e=>plan.some(h=>p.controls[h].wires.includes(e.rank))||
      !subset.some(i=>p.events[i].wires.includes(e.rank)));
    p.duties.forEach((d,t)=>{
      if(best[t]<=cost)return;
      const seen=new Set(d.starts);
      let before=-1;
      while(before!==seen.size){
        before=seen.size;
        for(const e of intact)if(seen.has(e.from))seen.add(e.to);
      }
      if(!d.ends.some(i=>seen.has(i)))best[t]=cost;
    });
  }
  return best;
}
function enumerate(p:Problem){
  const eligible=powerset(p.controls).filter(set=>p.controls.every((c,i)=>
    c.state==="required"?set.includes(i):c.state!=="excluded"||!set.includes(i)));
  const valid=eligible.map(ids=>({ids,spend:ids.reduce((n,i)=>n+p.controls[i].cost,0),risk:risk(p,ids)}))
    .filter(row=>row.risk.every((loss,i)=>loss>p.duties[i].tolerance));
  return {valid,price:Math.min(...valid.map(row=>row.spend))};
}

function review(p:Problem,x:Plan,ref:ReturnType<typeof enumerate>,exact:boolean){
  expect(x.probes).toBeLessThanOrEqual(x.budget);
  if(exact||x.status==="optimal"||x.status==="impossible"){
    expect(x.status).toBe(ref.valid.length?"optimal":"impossible");
    expect(x.lower??Infinity).toBe(ref.price);
    expect(x.upper??Infinity).toBe(ref.price);
  }
  if(x.lower!==null)expect(x.lower).toBeLessThanOrEqual(ref.price);
  if(x.upper!==null){
    const witness=ref.valid.find(row=>row.ids.join()===x.selected.join());
    expect(witness?.spend).toBe(x.upper);
    expect(x.after).toHaveLength(p.duties.length);
    x.after.forEach((row,i)=>{
      expect(row.verdict).toBe("pass");
      if(row.lower===null)expect(witness!.risk[i]).toBe(Infinity);
      else {
        expect(row.lower).toBeLessThanOrEqual(witness!.risk[i]);
        expect(row.upper).toBeGreaterThanOrEqual(witness!.risk[i]);
      }
    });
  }else{
    expect(x.selected).toEqual([]);
    expect(x.after).toEqual([]);
  }
  expect(x.packed).toBeLessThanOrEqual(ref.price);
  const loads=p.controls.map(()=>0);
  x.obstacles.forEach((loss,i)=>{
    expect(validObstacle(p,loss)).toBe(true);
    expect(ref.valid.every(row=>row.ids.some(id=>loss.options.includes(id)))).toBe(true);
    for(const id of loss.options)loads[id]+=x.charges[i];
  });
  expect(loads.every((v,i)=>v<=p.controls[i].cost)).toBe(true);
}

describe("joint protection",()=>{
  it("prices three services together and distinguishes loss tolerance from investment",()=>{
    const p=twin();
    const x=planProtection(p,full);
    review(p,x,enumerate(p),true);
    expect(x).toMatchObject({lower:7,upper:7,selected:[0,2,5],proof:"packing"});
    const first=x.obstacles[0];
    expect(validObstacle(p,{...first,loss:first.loss-1})).toBe(false);
    expect(validObstacle(p,{...first,options:first.options.slice(1)})).toBe(false);
    expect(validObstacle(p,{...first,crossing:[]})).toBe(false);
    p.controls[5].state="excluded";
    const next=planProtection(p,full);
    review(p,next,enumerate(p),true);
    expect(next).toMatchObject({upper:9,selected:[0,1,2]});
    p.duties=p.duties.slice(0,1);
    for(const [tolerance,price]of [[7,0],[8,3],[9,5]]){
      p.duties[0].tolerance=tolerance;
      const row=planProtection(p,full);
      review(p,row,enumerate(p),true);
      expect(row.upper).toBe(price);
    }
  });
  it("keeps a feasible incumbent and honest bounds if either search cannot finish",()=>{
    const p=twin(), ref=enumerate(p);
    for(const probes of [2,4,7,14,26,31,44,100,8192])for(const branches of [0,1,2,4,10,18])
      review(p,planProtection(p,{probes,branches}),ref,false);
    expect(planProtection(p,{...full,branches:0}).status).toBe("bounded");
    expect(planProtection(p,{...full,probes:2}).status).toBe("unknown");
    p.controls.forEach((c,i)=>c.state=i===1?"required":"excluded");
    review(p,planProtection(p,full),enumerate(p),true);
  });
  it("refuses invalid identifiers and work requests before running the graph",()=>{
    const p=twin();
    for(const patch of [{cost:0},{events:[0,0]},{events:[6]},{wires:[4000]},{wires:[90,90]},{cost:1.1}]){
      expect(()=>planProtection({...p,controls:[{...p.controls[0],...patch}]},full)).toThrow();
    }
    expect(()=>planProtection({...p,duties:[]},full)).toThrow();
    expect(()=>planProtection(p,{...full,probes:1})).toThrow();
    expect(()=>planProtection(p,{...full,branches:4097})).toThrow();
  });
  it("matches exhaustive designs with shared causes, fixed obligations, loops and overlapping wire shields",()=>{
    let seed=19482;
    const roll=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(n*seed/4294967296);};
    const sample=(n:number,f:(i:number)=>number)=>Array.from({length:n},(_,i)=>f(i));
    for(let t=0;t<256;++t){
      const size=2+roll(6);
      const edges=sample(size-1+roll(10),i=>i).map((i)=>({rank:2*i,from:i<size-1?i:roll(size),to:i<size-1?i+1:roll(size)}));
      const events=sample(1+roll(6),i=>i).map(i=>({name:"event"+i,cost:1+roll(8),wires:edges.filter(()=>roll(4)===0).map(e=>e.rank)}));
      const controls:Control[]=sample(1+roll(6),i=>i).map(i=>{
        const names=events.flatMap((_,k)=>roll(5)===0?[k]:[]);
        const wires=edges.flatMap(e=>roll(9)===0?[e.rank]:[]);
        if(!wires.length&&!names.length)names.push(roll(events.length));
        return {name:"control"+i,cost:1+roll(13),wires,events:names,state:roll(8)===0?"excluded":roll(8)===0?"required":"available"};
      });
      const duties=sample(1+roll(3),n=>n).map(j=>{
        const from=j?roll(size):0, to=j?(from+1+roll(size-1))%size:size-1;
        return {starts:[from],ends:[to],tolerance:roll(13)};
      });
      const p={size,edges,duties,controls,events};
      const ref=enumerate(p);
      review(p,planProtection(p,full),ref,true);
      review(p,planProtection(p,{probes:2+roll(21),branches:roll(5)}),ref,false);
    }
  },90000);
});
