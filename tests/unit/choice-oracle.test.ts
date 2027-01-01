import { describe, expect, it } from "vitest";
import { classify, coords, count, read, type Problem, type Prices } from "@/domain/studio/choice/grid";
import { analyze, observe, replay } from "@/domain/studio/choice/policy";

// An intentionally small, independent oracle. Enumerate every affordable
// next question recursively without a cache, state encoding, dominance
// pruning, interval bounds or sharing across deadlines.
function brute(p:Problem,fees:Prices["probes"],wait:number){
  const {axes,rows,alternatives}=p;
  const losses=rows.map(row=>{
    const costs=alternatives.map(a=>{
      const [price,...excess]=row.values[a];
      if(price===null||excess.includes(null))throw Error("Oracle needs a complete table.");
      return excess.some(n=>n!>0)?Infinity:price;
    });
    const base=Math.min(...costs);
    return costs.map(x=>Number.isFinite(x)?x-base:Infinity);
  });
  function visit(group:number[],questions:string[],time:number):number{
    let best=Math.min(...alternatives.map((_,i)=>Math.max(...group.map(k=>losses[k][i]))));
    for(const q of questions){
      const j=axes.findIndex(a=>a.name===q),{cost,delay}=fees[q];
      if(time<delay)continue;
      const branches=axes[j].levels.map((_,l)=>visit(group.filter(k=>rows[k].at[j]===l),
        questions.filter(k=>k!==q),time-delay));
      best=Math.min(best,cost+delay+Math.max(...branches));
    }
    return best;
  }
  const loss=visit(rows.map((_,i)=>i),Object.keys(fees),wait);
  return Number.isFinite(loss)?loss:null;
}

function factory(seed:number){
  let s=seed;
  function roll(n:number){
    s=(Math.imul(s,1664525)+1013904223)>>>0;
    return Math.floor(n*s/2**32);
  }
  return (n:number,patchy=false)=>{
    const alternatives=["b","c","a"].slice(0,2+roll(2));
    const axes=Array.from({length:n},(_,j)=>({name:"x"+j,levels:!j&&roll(2)?["lo","mid","hi"]:["on","off"],observable:roll(6)!==1}));
    const probes=Object.fromEntries(axes.filter(a=>a.observable&&roll(7)!==2)
      .map(a=>[a.name,{cost:roll(4),delay:roll(4)}]));
    let unknown=0;
    const p:Problem={id:"random",unit:"units",regret:roll(13),axes,alternatives,limits:["late"],
      rows:Array.from({length:count(axes)},(_,i)=>({at:coords(axes,i),values:Object.fromEntries(alternatives.map(a=>{
        const cost=roll(26)-13;
        return [a,[cost,patchy&&unknown<4&&!roll(3)?(++unknown,null):roll(4)-2]];
      }))}))};
    return {p,probes,unknown};
  };
}

describe("regret across information states",()=>{
  it("matches exhaustive enumeration at every integer deadline, including exact breakpoints and impossible groups",()=>{
    const gen=factory(71023);
    let seen=0,feasible=0,unavailable=0;
    for(let k=0;k<144;k++){
      const {p,probes}=gen(k%12===0?4:3),end=Object.values(probes).reduce((n,x)=>n+x.delay,0)+1;
      let best:number|null=null;
      const points=[];let minimum:null|number=null;
      for(let max_wait=0;max_wait<=end;max_wait++){
        const d=analyze(p,{probes,max_wait});
        const truth=brute(p,probes,max_wait);
        seen++;if(truth!==null)feasible++;else unavailable++;
        expect(d.worst).toBe(truth);expect(d.floor).toBe(truth);
        expect(d.status).toBe(truth!==null&&truth<=p.regret?"ready":"hold");
        if(best!==truth){points.push([max_wait,truth]);best=truth;}
        if(d.status==="ready"&&minimum===null)minimum=max_wait;
        if(d.upper.tree)for(const [i,r] of d.ledger.entries()){
          const {action,history,wait,fee}=replay(d.upper.tree,p,i);
          const row=p.rows[i].values;
          const base=Math.min(...p.alternatives.filter(a=>row[a][1]!<=0).map(a=>row[a][0]!));
          expect(row[action][1]).toBeLessThanOrEqual(0);
          expect(r.loss).toBe(fee+wait+row[action][0]!-base);
          expect(r.loss).toBeLessThanOrEqual(truth!);
          expect(wait).toBeLessThanOrEqual(max_wait);
          expect(new Set(history.map(x=>x.probe)).size).toBe(history.length);
          for(const x of history)expect(Object.hasOwn(probes,x.probe)).toBe(true);
        }
        if(max_wait===end){
          expect(d.upper.points.map(x=>[x.wait,x.worst])).toEqual(points);
          expect(d.upper.minimumWait).toBe(minimum);
        }
      }
    }
    expect(seen).toBeGreaterThan(500);expect(feasible).toBeGreaterThan(140);expect(unavailable).toBeGreaterThan(40);
  });
  it("encloses every completion of 96 partially measured grids, and never uses an unresolved choice in the guaranteed rule",()=>{
    const gen=factory(7751);
    let checks=0;
    for(let k=0;k<96;k++){
      const {p,probes,unknown}=gen(2,true);
      const max_wait=k%6,d=analyze(p,{probes,max_wait});
      expect(d.open).toBe(unknown);
      for(let j=0;j<2**unknown;j++){
        const q=structuredClone(p);
        let bit=0;
        for(const r of q.rows)for(const a of q.alternatives){
          if(r.values[a][1]===null)r.values[a][1]=j&(1<<bit++)?1:-1;
        }
        const truth=brute(q,probes,max_wait)??Infinity;
        expect(d.floor??Infinity).toBeLessThanOrEqual(truth);
        expect(d.worst??Infinity).toBeGreaterThanOrEqual(truth);
        if(d.status==="hold")expect(truth).toBeGreaterThan(p.regret);
        if(d.status==="ready")expect(truth).toBeLessThanOrEqual(p.regret);
        d.ledger.forEach((r,i)=>expect(q.rows[i].values[r.action][1]).toBeLessThanOrEqual(0));
        checks++;
      }
    }
    expect(checks).toBeGreaterThan(400);
  });
  it("distinguishes a missing report from a free report and blocks a single impossible condition",()=>{
    const p:Problem={id:"Locked",unit:"credits",regret:0,axes:[{name:"side",levels:["left","right"],observable:true}],
      alternatives:["A","B"],limits:["bound"],rows:[
        {at:[0],values:{A:[-5,0],B:[0,1]}},{at:[1],values:{A:[0,1],B:[-3,0]}}]};
    const probe={side:{cost:0,delay:0}};
    const d=analyze(p,{max_wait:0,probes:{}});
    expect(d).toMatchObject({status:"hold",worst:null,floor:null,blocked:null});
    const e=analyze(p,{max_wait:0,probes:probe});
    expect(e.upper.fixed).toBeNull();expect(e.worst).toBe(0);
    expect(observe(e,[])).toMatchObject({status:"read",probe:"side"});
    expect(observe(e,[{probe:"side",value:"right",elapsed:0}])).toMatchObject({status:"review",action:"B"});
    p.rows[1].values.B[1]=null;
    expect(analyze(p,{max_wait:0,probes:probe})).toMatchObject({status:"open",worst:null,floor:0});
    p.rows[1].values.B[1]=1;
    expect(analyze(p,{max_wait:0,probes:probe})).toMatchObject({status:"hold",blocked:1});
    expect(classify([0,null,1])).toBe("excluded");
    expect(classify([0,null,0])).toBe("open");
  });
  it("prefers an immediate action for ties and supports exact large signed prices",()=>{
    const q=factory(42)(1);
    const alternatives=["B","A"];
    const p={...q.p,alternatives,axes:[{name:"side",levels:["left","right"],observable:true}],
      rows:[{at:[0],values:{B:[1e9,0],A:[-1e9,0]}},{at:[1],values:{B:[-1e9,0],A:[1e9,0]}}]};
    const plan=read({kind:"grid",problem:p,max_wait:1e9,probes:{side:{cost:1e9,delay:1e9}}});
    const d=analyze(p,plan);
    expect(d.upper.selected).toEqual({action:"A",wait:0,worst:2e9});
    expect(d.upper.first[0].selected?.worst).toBe(2e9);
  });
});
