import {z} from "zod";
import {parse} from "../../cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {request} from "./solve";
import {search} from "./search";
import {certify,hash,preview,select} from "./record";

const query=z.strictObject({
  show:z.enum(["summary","states","range","terms","pattern","trace","final","samples","trials","forecast","kernel"]).default("summary"),
  grid:request.optional(),search:search.optional(),selection:select.optional(),expected:hash.optional()
});
function decimal(s:string){
  const [a,b="1"]=s.split("/");
  return Number((Number(a)/Number(b)).toPrecision(8));
}

export async function inspect(a:Assembly,value:unknown,offset=0,limit=6){
  const v=parse(query,value);
  if(v.selection&&(v.grid||v.search))fail("Use the selection alone for this preview.");
  if(v.show!=="summary"&&!v.expected)fail("Use expected from the history summary.");
  const p=v.selection?(await preview(a,v.selection)).proof:await certify(a,{grid:v.grid,search:v.search});
  if(v.expected&&v.expected!==p.expected)fail("The history evidence changed. Check the current model.");
  const base={source:p.source,expected:p.expected,draft_only:true,external_action_authorized:false};
  const page=<T>(rows:T[],cap=8)=>{
    const items=rows.slice(offset,offset+Math.min(limit,cap));
    const next=offset+items.length;
    return {...base,total:rows.length,items,...(next<rows.length?{next}:{})};
  };
  const {grid,run}=p,t=p.states[grid.target];
  switch(v.show){
    case "summary":return {...base,status:p.status,constant:p.fixedStatus,states:p.states.length,
      requires_change:p.changing,grid,step:p.step,unit:p.unit,tail_bounded:p.tail,
      target:{path:p.coordinates[t.i].path,status:t.status,safe_through:t.safeUntil,hit_by:t.hitBy,
        replay_ticks:p.path.stop,segments:p.path.steps.length,approx_lower:decimal(t.lower),
        approx_upper:decimal(t.peak??t.upper)},
      ...(run?{attempts:run.rows.length,stop:run.stop,least_on_grid:run.least,work_cap:run.cap,
        ...(run.pick?{setting:[run.pick.path,run.pick.value],selection:{base:p.source,grid,search:p.search,expected:p.expected}}:{})}:{}),
      ...(!run?{max_attempts:p.budget}:{})};
    case "states":return page(p.states.map(s=>({index:s.i,path:p.coordinates[s.i].path,unit:p.coordinates[s.i].unit,
      status:s.status,constant:s.fixedStatus,rate:s.rate,limit:s.limit,by:s.hitBy,safe_through:s.safeUntil})));
    case "range":return {...base,...t};
    case "terms":return page(p.contributions);
    case "trace":return {...page(p.path.path),step:p.step};
    case "final":return {...page(p.path.final),at:p.path.at};
    case "samples":return {...page(p.samples,4),step:p.step};
    case "pattern":return {...page(p.path.steps),step:p.step,rates:p.states.map(x=>x.rate),
      order:"states",meaning:"Multiply each rate by its sign, beginning tick included and end excluded."};
    case "kernel":return {...base,...p.kernel,horizon:p.horizon,q:p.q,tail:p.tail};
    case "trials":return page((run??fail("Specify a setting search.")).rows.map(({id,path,from,tick,status,reason,value,first,by})=>
      ({id,path,from,tick,status,reason,value,first,by})));
    case "forecast":return page(run?.pick?.peak??fail("No verified forecast."));
  }
}
