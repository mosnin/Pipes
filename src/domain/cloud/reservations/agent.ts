import {z} from "zod";
import {instanceOf} from "../hierarchy";
import {invalid,parse} from "../plan";
import type {Version} from "../records";
import {atPoint,blankPool,checkCalendar,materialize,poolCells,poolSchema,score,solvePool,witness} from "./solve";
import {requestFor,reservation} from "./draft";
import {poolObligations} from "./systems-pro";

const query=z.strictObject({
  show:z.enum(["inputs","frontier","calendar","witness","pro","draft","reserved"]).optional(),
  input:poolSchema.optional(),point:z.number().int().min(0).max(4095).optional(),
  original:z.boolean().optional(),slot:z.number().int().min(1).max(36).optional()
});
export function page<T>(all:T[],offset:number,limit:number){
  const end=offset+limit;
  return {total:all.length,items:all.slice(offset,end),...(end<all.length?{next:end}:{})};
}
export async function inspectPool(v:Version,raw:unknown,offset=0,limit=6){
  if(raw&&typeof raw==="object"&&"show" in raw&&typeof raw.show==="string"&&
     ["compare","trace","obstruction","coordinate","groups","waves"].includes(raw.show)){
    const {parseQuery,inspect}=await import("../coordinated/agent");
    return inspect(v,parseQuery(raw),offset,limit);
  }
  const cells=poolCells(v.plan);
  if(!cells.length)invalid("Choose a system containing turn policies.");
  const q=parse(query,raw);
  const show=q.show??(q.input?"frontier":"inputs");
  if(q.slot!==undefined&&show!=="witness")invalid("Use slot for a witness.");
  if((q.point!==undefined||q.original)&&!["calendar","witness","pro","draft"].includes(show))
    invalid("Select one calendar for this inspection.");
  if(q.original&&(q.point!==undefined||show==="draft"))invalid("Select a tradeoff to create a draft.");
  const version=v.id;
  if(show==="inputs"||show==="reserved") {
    if(q.input)invalid("Read the pinned system without supplying a replacement input.");
    if(show==="reserved"){
      const p=v.pool??invalid("Choose a system with a saved reservation.");
      const {rows,...summary}=p.calendar;
      return {version,parent:p.version,expected:p.expected,unit:p.input.unit,capacity:p.input.capacity,
        checks:checkCalendar(p.calendar,p.input.capacity),...summary,...page(rows,offset,limit)};
    }
    const defaults=blankPool(cells);
    return {version,basis:"One slot per turn. Set amounts explicitly for each occurrence.",
      ...page(cells.map(({id,table},i)=>({id,path:instanceOf(v.hierarchy,id)?.path??"",turns:table.slots,
        streams:table.lanes.map(l=>l.source),control:table.control,example:defaults.cells[i]})),offset,limit)};
  }
  const r=solvePool(cells,q.input??invalid("Provide the shared limit, unit and every cell assignment."));
  const base={version,status:r.status,before:score(r.original),minimum:r.minimum,meter:r.meter,
    ...(r.preferred<0?{}:{preferred:r.preferred})};
  if(show==="frontier")return {...base,...page(r.points.map((p,i)=>({point:i,...score(p),fits:p.peak<=r.input.capacity})),offset,limit)};
  const point=q.point??r.preferred;
  if(show==="draft"){
    if(v.state==="retired")invalid("Choose an active version.");
    const p=await reservation(version,r,point);
    return {proposal:{pool:requestFor(p)},...score(atPoint(r,point))};
  }
  const book=materialize(r,q.original?r.original:atPoint(r,point));
  if(show==="pro")return poolObligations(r.input,book);
  const {rows,...summary}=book;
  const selected=q.original?{original:true}:{point};
  if(show==="witness"){
    const slot=q.slot??book.load.indexOf(book.peak)+1;
    return {version,...selected,slot,load:book.load[slot-1],capacity:r.input.capacity,
      ...page(witness(cells,book,slot),offset,limit)};
  }
  return {...base,...selected,checks:checkCalendar(book,r.input.capacity),...summary,...page(rows,offset,limit)};
}
