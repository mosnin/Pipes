import {z} from "zod";
import {decimal} from "../invariance/fraction";
import {unit} from "../switching/interval";
import {fail,identifier} from "../format";
import {bit,indices,stations} from "./choose";
import {distance,type Bound,type Study} from "./model";

// Numeric observations are interpreted as their round-tripping decimal.
// Compare against the outer band without floating point endpoint rounding.
export function contains(b:Bound,tolerance:number,reading:number) {
  const r=decimal(reading),t=decimal(tolerance);
  const x=r.n*unit*t.d;
  const radius=t.n*r.d*unit;
  const scale=r.d*t.d;
  return BigInt(b.lo)*scale<=x+radius&&BigInt(b.hi)*scale>=x-radius;
}

export const measurements=z.record(identifier,z.number().min(-1e80).max(1e80).refine(
  v=>!v||Math.abs(v)>=1e-80,"Use a larger unit scale."
));

// If a station returns only part of its order, discard the entire station.
// A single bad station may disagree on any number of columns.
export function classify(r:Study,input:unknown) {
  const checked=measurements.safeParse(input);
  if(!checked.success)fail("Use a finite reading from each completed test.");
  const observations=checked.data;
  const {tests,designs,missing,faulty}=r.plan;
  const group=stations(tests);
  const set=r.study.choice.set;
  const ordered=indices(set);
  if(Object.keys(observations).some(id=>!ordered.some(k=>tests[k].id===id)))fail("Report only tests selected for this plan.");
  const absent=ordered.filter(k=>!Object.hasOwn(observations,tests[k].id));
  const gone=group.occupied(absent.reduce((acc,k)=>acc|bit(k),0));
  const lost=group.active(gone);
  const valid=ordered.filter(k=>!(group.station[k]&gone));
  const candidates=designs.map(({id,group:label},i)=>{
    const conflict=valid.filter(k=>!contains(r.predictions[i][k],tests[k].tolerance,observations[tests[k].id]));
    const out=group.active(group.occupied(conflict.reduce((v,k)=>v|bit(k),0)));
    return {id,group:label,out,tests:conflict.map(k=>tests[k].id),possible:out.length<=faulty};
  });
  const groups=[...new Set(candidates.filter(c=>c.possible).map(c=>c.group))];
  const eligible=lost.length<=missing&&r.study.status==="ready";
  if(eligible&&groups.length>1)fail("Reported readings contradict the distance guarantee.");
  const status=!groups.length?"inconsistent":groups.length>1?"ambiguous":eligible?"identified":"provisional";
  return {status,groups,candidates,lost,read:valid.length,selected:ordered.length,withinLossLimit:lost.length<=missing,
    external_action_authorized:false} as const;
}

export function investigate(r:Study,index:number,whole=false){
  const row=r.study.rows[index]??fail("Choose a pair of designs from different groups.");
  const {tests,designs,faulty,missing}=r.plan;
  const {a,b}=row,group=stations(tests);
  const chosen=whole?bit(tests.length)-1:r.study.choice.set;
  const proved=group.occupied(chosen&row.separate);
  const possible=group.occupied(chosen&row.maybe);
  const guaranteed=group.active(proved).length;
  const maximum=group.active(possible).length;
  const shared=maximum<=2*faulty+missing;
  const names=group.active(possible);
  const actions=group.active(group.occupied(chosen)).map(station=>{
    const at=names.indexOf(station);
    const action=!shared?null:at<0?"common":at<missing?"missing":at<missing+faulty?"left":"right";
    const values=indices(chosen).filter(k=>tests[k].station===station).map(k=>{
      const t=tests[k],l=r.predictions[a][k],q=r.predictions[b][k];
      return {test:k,result:distance(l,q,t.tolerance),left:l,right:q};
    });
    return {station,action,values};
  });
  return {a:designs[a].id,b:designs[b].id,guaranteed,maximum,needed:r.study.need,
    outcome:shared?"confusable":guaranteed>=r.study.need?"distinct":"precision",
    actions};
}
