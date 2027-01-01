// @vitest-environment node
import {describe,it,expect} from "vitest";
import {activationCounts,caseMix,mixReview,readMixReview,type Options,type Admissions} from "../../integrations/fabric1/work-mix.mjs";
import {mixExample,admissions} from "@/domain/evals/mix-examples";
import {compareDeliveries,type Delivery} from "@/domain/evals/delivery";

const first=admissions(mixExample("reversal"));
const fleet=admissions(mixExample("fleet"));
const gap=admissions(mixExample("gaps"));

function records(file:Admissions,k:"before"|"after"){
  return file.groups.flatMap((g,i)=>Array.from({length:g[k][0]},(_,j):Delivery=>({
    id:i+"_"+j,group:"group"+i,costMicros:0,
    outcome:j<g[k][1]?"delivered":j<g[k][1]+g[k][2]?"open":"failed"
  })));
}

describe("common population delivery comparisons",()=>{
  it("recovers the reversal even at the most favorable common population",()=>{
    expect(caseMix(first,{shiftBP:10000})).toMatchObject({
      raw:[.06,.06],fixed:[-.075,-.075],bounded:[-.1,-.05],composition:[.135,.135],verdict:"misses",
      lower:{shares:[0,1],moved:.5},upper:{shares:[1,0],moved:.5},
      firstMissBP:0,firstHitBP:null,reverses:true,reversesThroughout:true,external_action_authorized:false
    });
    expect(caseMix(first,{targetBP:-800,shiftBP:1000})).toMatchObject({verdict:"holds",firstMissBP:1001});
    expect(caseMix(first,{reference:"after"}).fixed).toEqual([-.06,-.06]);
    expect(caseMix(first,{reference:"custom",weights:[1,3]}).fixed).toEqual([-.0875,-.0875]);
    expect(caseMix(first,{reference:"pooled"}).fixed).toEqual([-.0675,-.0675]);
  });
  it("finds the smallest whole basis point shift past a fleet target and returns a realizing mix",()=>{
    const choose=(shiftBP:number)=>caseMix(fleet,{shiftBP,targetBP:500});
    expect(choose(0)).toMatchObject({verdict:"holds",raw:[.055,.055],fixed:[.0675,.0675],composition:[-.0125,-.0125],firstMissBP:438});
    expect(choose(437).verdict).toBe("holds");
    expect(choose(438)).toMatchObject({verdict:"unresolved",lower:{moves:[[0,2,.0438]]}});
    expect(choose(1000)).toMatchObject({bounded:[.0275,.1075],lower:{shares:[.4,.3,.3]},upper:{shares:[.6,.3,.1]}});
    expect(caseMix(fleet,{targetBP:1000,shiftBP:812}).verdict).toBe("misses");
    expect(caseMix(fleet,{targetBP:1000,shiftBP:813})).toMatchObject({firstHitBP:813,verdict:"unresolved"});
  });
  it("allows every outcome for an absent group, preserves the delivery estimand and couples unresolved starts",()=>{
    for(const f of [gap,fleet,first]){
      const plain=compareDeliveries(records(f,"before"),records(f,"after")).comparison!;
      const scored=caseMix(f);
      for(const k of ["low","high"] as const){
        const i=k==="low"?0:1;
        expect(scored.fixed[i]).toBeCloseTo(plain.adjusted[k],13);
        expect(scored.raw[i]).toBeCloseTo(plain.raw[k],13);
      }
    }
    expect(caseMix(gap)).toMatchObject({unsupported:.15,missingBefore:[],missingAfter:[2],unresolved:[0,1],raw:[.01,.1],verdict:"unresolved",open:[3,6]});
    expect(caseMix({format:first.format,groups:[{before:[5,1,3],after:[8,1,7]}]})).toMatchObject({
      raw:[-.675,.8],composition:[0,0],any:[-.675,.8],firstHitBP:0,firstMissBP:0
    });
    const distinct={format:first.format,groups:[{before:[1,1,0],after:[0,0,0]},{before:[0,0,0],after:[1,1,0]}]};
    expect(caseMix(distinct,{reference:"equal"})).toMatchObject({fixed:[-.5,.5],bounded:[-.5,.5],raw:[0,0],composition:[-.5,.5],unsupported:1});
  });
  it("handles tied rates, large denominators, zero reference shares and exact equality",()=>{
    const groups=Array.from({length:100},(_,i)=>({before:[9999799-i,i,0],after:[9999799-i,i,0]}));
    const wide=caseMix({format:first.format,groups},{shiftBP:10000});
    expect(wide).toMatchObject({verdict:"holds",bounded:[0,0],firstMissBP:null,lower:{moves:[]}});
    expect(caseMix(first,{reference:"custom",weights:[0,1],targetBP:-500,shiftBP:9999})).toMatchObject({verdict:"misses",firstHitBP:10000});
  });
  it("reconstructs a review and rejects changes to settings, evidence, witnesses or authority",()=>{
    const file=mixReview(gap,{reference:"custom",weights:[2,3,7],shiftBP:1341,targetBP:-70});
    const copy=()=>JSON.parse(JSON.stringify(file));
    expect(readMixReview(copy())).toEqual(file);
    for(const edit of [
      (q:typeof file)=>q.result.lower.shares[0]+=.1,
      (q:typeof file)=>q.counts.groups[0].after[0]++,
      (q:typeof file)=>q.settings.shiftBP++,
      (q:typeof file)=>q.result.lines[0].pop(),
      (q:typeof file)=>q.result.groups[0].after[0]++,
      (q:typeof file)=>Object.assign(q,{external_action_authorized:true}),
      (q:typeof file)=>Object.assign(q,{details:"unapproved field"})]){
      const q=copy();edit(q);
      expect(()=>readMixReview(q)).toThrow();
    }
    expect(JSON.stringify(file)).not.toContain("Queue");
    expect(()=>readMixReview({})).toThrow();
  });
  it("draws the transfer breakpoints and preserves the endpoint between knots",()=>{
    for(const example of [gap,first,fleet]){
      const r=caseMix(example);
      for(const [i,line] of r.lines.entries()){
        expect(line[0]).toEqual([0,r.fixed[i]]);
        expect(line.at(-1)).toEqual([1,r.any[i]]);
        for(const bp of [1,49,82,343,935,1235,4000,6153,9999]){
          const share=bp/10000;
          const j=line.findIndex(([x])=>x>=share);
          const [x,y]=line[j-1],[x2,y2]=line[j];
          expect(caseMix(example,{shiftBP:bp}).bounded[i]).toBeCloseTo(y+(share-x)/(x2-x)*(y2-y),13);
        }
      }
    }
  });

  it("rejects unrecognized fields, invalid counts, ambiguous weights and incomplete windows",()=>{
    for(const input of [null,{},[],{...first,trace:"private"},{...first,groups:new Array(2)},
      ...[[1,1,1],[0,1,0],[2,NaN,0],[1,.5,0],[10000001,0,0],[0,0,0],[2,0,-1],[1,1]].map(before=>
        ({...first,groups:[{before,after:[1,0,0]}]}))])
      expect(()=>caseMix(input)).toThrow();
    for(const opt of [{targetBP:10001},{shiftBP:-1},{shiftBP:10.5},{reference:"other"},{weights:[1,1]},
      {reference:"custom",weights:[1]},{reference:"custom",weights:[0,0]},{reference:"custom",weights:[1,-1]},{extra:10}])
      expect(()=>caseMix(first,opt as Options)).toThrow();
  });
  it("strips trigger names and all execution details from the portable counts",()=>{
    const rows=compareDeliveries(records(gap,"before"),records(gap,"after"));
    const event={id:"activation_private",phase:"pending",groups:rows.groups};
    const counts=activationCounts(event,event.id);
    expect(counts).toEqual(gap);
    expect(JSON.stringify(counts)).not.toMatch(/private|group[0-9]|exception|open|cost|records/);
    expect(()=>activationCounts(event,"stale")).toThrow();
    for(const phase of ["collecting","untracked","short_baseline","initial","complete","missing_trigger"])
      expect(()=>activationCounts({...event,phase},event.id)).toThrow();
    expect(()=>activationCounts({...event,groups:[...event.groups,event.groups[0]]},event.id)).toThrow();
    event.groups[0].before.delivered++;
    expect(()=>activationCounts(event,event.id)).toThrow();
  });
});
