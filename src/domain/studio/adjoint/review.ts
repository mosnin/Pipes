import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {evaluate} from "../evaluate";
import {BOUNDS,fail,ModelError} from "../format";
import {releaseId} from "../release";
import {probe} from "./probe";
import {adjoint,type Gradient} from "./reverse";
import {choose,finite,goalFor,schema,timeline} from "./selection";
import {proposal} from "./trial";

export type Report=Awaited<ReturnType<typeof review>>["report"];
const summary=(g:Gradient)=>({dt:g.dt,value:g.reading.value,at:g.reading.at,ties:g.ties,
  notices:g.notices,audit:g.audit});

export async function review(a:Assembly,input:unknown){
  const parsed=schema.safeParse(input);
  if(!parsed.success)fail("Check the measurement, setting and proposed change.");
  const s=parsed.data,base=evaluate(a);
  const goal=goalFor(a,base,s);
  const g=adjoint(a,base.run,goal);
  const {rows,at,selected}=choose(a,g,s);
  const steps=timeline(selected,base.run.times);
  // Count nominal work, the proposed book on both grids and every
  // paired scenario before allocating optional finite probes.
  const grids=2*a.work<=BOUNDS.samples&&3*a.work<=BOUNDS.studyWork;
  const extra=s.change===undefined?0:3+6*(a.book.scenarios?.length??0);
  const room=grids&&(3+extra)*a.work<=BOUNDS.studyWork;
  const reserved=(grids?3:1)+(room?extra:0);
  const rounds=Math.min(2,Math.max(0,Math.floor((BOUNDS.studyWork/a.work-reserved)/2)));
  const check=probe(a,base,goal,selected,rounds);
  let fine:ReturnType<typeof evaluate>|undefined;
  let refined:(ReturnType<typeof summary>&{slope:number;difference:number})|undefined;
  let skipped:string|undefined;
  if(grids){
    try{
      fine=evaluate(a,{},true);
      const second=adjoint(a,fine.run,goal);
      const choice=choose(a,second,{...s,setting:selected.summary.path}).selected.summary;
      refined={...summary(second),slope:choice.slope,difference:finite(choice.slope-selected.summary.slope)};
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      skipped=e.message;
    }
  }else skipped="Half step exceeds the sample budget.";
  const change=s.change!==undefined?proposal(a,goal,selected,s.change,base,fine,room&&!!refined):undefined;
  const source=await releaseId(a.book),draft=change?.book&&await releaseId(change.book);
  const recipe={edition:"fabric1.sensitivity.v1",source,request:s,goal,reading:g.reading.value,
    selected:selected.summary,check,refined,skipped,trial:change?.trial,draft};
  const expected="fsg_"+await sha256Hex(canonicalJson(recipe));
  const report={...recipe,expected,unit:g.reading.unit,clock:a.book.time.unit,start:a.book.time.start,
    original:summary(g),settings:rows,at,steps,total:g.derivatives.length,
    members:selected.items.map(({path,value,slope,initial})=>({path,value,slope,initial}))};
  return {report,book:change?.book};
}
