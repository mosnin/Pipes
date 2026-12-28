import {missedTiming} from "../temporal/summary";
import {fail,type Family} from "../format";
import type {Candidate,Study} from "../study";

const vector=(c:Candidate)=>{
  const p=c.architecture??fail("Choose an architecture comparison.");
  return [...p.choices,...(p.indices??[])];
};

function reading(s:Study,id:number){
  const goal=s.spec.objective;
  const count=s.spec.design.length;
  // A held-out case, including its paired replay, can never explain how
  // this design ranked. Only the original screening rows are eligible.
  const rows=s.trials.filter(r=>r.candidate===id&&r.scenario<count&&(r.phase==="design"||r.phase==="finer"));
  const fine=rows.filter(t=>t.phase==="finer");
  const valid=rows.length===2*count&&fine.length===count&&!rows.some(r=>r.error)&&fine.every(t=>!!t.pair&&
    t.pair.reasons.every(reason=>reason==="criteria"));
  const pass=valid&&rows.every(t=>t.complete)&&fine.every(t=>t.pair?.ok);
  const values=goal?rows.map(r=>r.observations[goal.reading]):[];
  const value=!goal||!valid||!values.every(Number.isFinite)?undefined:
    goal.direction==="min"?Math.max(...values):Math.min(...values);
  // Limit tool output even on a large model. The index opens the full case.
  const first=rows.find(r=>r.error||!r.complete||r.pair?.ok===false);
  const failed=first?{
    index:s.trials.indexOf(first),condition:first.scenario,step:first.phase==="finer"?"half":"full",
    criteria:first.breaches.slice(0,4),total:first.breaches.length,
    other:[
      first.error?"calculation":"",first.budgets?"capacity":"",first.unsafe?"negative stock":"",
      first.missing?"missing check":"",missedTiming(first)?"timing":"",
      first.events?.misses.length||first.events?.violations?"events":""
    ].filter(Boolean)
  }:undefined;
  return {id,valid,pass,value,missed:fine.filter(t=>!t.pair?.ok).length,...(failed?{failed}:{})};
}
type Reading=ReturnType<typeof reading>;

function factorial(k:number):number{
  return k<2?1:k*factorial(k-1);
}

// With <=60 proposals, a complete cube has at most five changed factors.
// Larger partial cubes stay sparse: no allocation grows with 2**positions.
export function effects(s:Study,family:Family,index=s.selected){
  const selected=s.candidates.find(c=>c.id===index);
  if(!selected)return fail("Choose a valid architecture design number.");
  if(!s.search||!selected?.architecture)fail("Choose a valid architecture design number.");
  const slots=family.slots.length,axes=s.spec.axes;
  const values=vector(selected);
  if(values.length!==slots+axes.length)fail("Use the original library and settings.");
  const changes=values.flatMap((choice,i)=>choice===0?[]:[i]);
  const key=(choices:number[])=>changes.map(i=>choices[i]?"1":"0").join("");
  const n=changes.length,empty="0".repeat(n),full="1".repeat(n);
  const observations=new Map<string,Reading>();
  for(const item of s.candidates){
    const v=vector(item);
    if(v.length!==values.length)fail("The measured settings do not match the search.");
    if(v.some((x,i)=>x&&x!==values[i]))continue;
    const id=key(v);
    if(observations.has(id))fail("Duplicate intervention in the comparison.");
    observations.set(id,reading(s,item.id));
  }
  const baseline=observations.get(empty),chosen=observations.get(full);
  if(!baseline||!chosen)fail("Check the original installation and selected design.");
  const expected=BigInt(1)<<BigInt(n);
  const sampled=[...observations.values()];
  const usable=sampled.filter(x=>x.valid).length;
  const complete=BigInt(usable)===expected;
  const replace=(key:string,i:number,value:string)=>key.slice(0,i)+value+key.slice(i+1);
  const rows=changes.map((i,j)=>{
    const path=i<slots?family.slots[i].path:axes[i-slots].path;
    const change=i<slots?family.slots[i].options[values[i]-1]:selected.settings[path];
    const alone=observations.get(replace(empty,j,"1"));
    const without=observations.get(replace(full,j,"0"));
    const needed=chosen.pass&&without?.valid?!without.pass:undefined;
    let average:number|undefined;
    if(complete&&s.spec.objective&&sampled.every(x=>x.value!==undefined)){
      let sum=0;
      // Exact subset weights for a uniformly random order. No model fit
      // and no estimates for missing combinations.
      for(const [mask,prior] of observations)if(mask[j]==="0"){
        const after=observations.get(replace(mask,j,"1"))!;
        const size=mask.split("1").length-1;
        const weight=factorial(size)*factorial(n-1-size)/factorial(n);
        sum+=weight*(after.value!-prior.value!);
      }
      if(Number.isFinite(sum))average=sum;
    }
    return {path,change,alone,without,needed,average};
  });
  const difference=chosen.value!==undefined&&baseline.value!==undefined?chosen.value-baseline.value:undefined;
  const delta=difference!==undefined&&Number.isFinite(difference)?difference:undefined;
  const additive=complete&&delta!==undefined&&rows.every(row=>row.alone?.value!==undefined)?
    rows.reduce((sum,r)=>sum+r.alone!.value!-baseline.value!,0):undefined;
  const excess=additive!==undefined?delta!-additive:undefined;
  return {baseline,chosen,objective:s.spec.objective,expected:String(expected),observed:sampled.length,usable,complete,
    delta,interaction:excess!==undefined&&Number.isFinite(excess)?excess:undefined,rows};
}
export type Effects=ReturnType<typeof effects>;
