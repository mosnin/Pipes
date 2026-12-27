import {z} from "zod";
import {reserveTotal} from "@/domain/studio/capacity";
import {invalid,parse,type Plan} from "../plan";
import {baseline,frontier,type Point} from "./frontier";
import {cellOffers,type Cell,type Allocation} from "./local";

const slot=z.number().int().min(1).max(25);
const allocation=z.strictObject({
  id:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/),
  amounts:z.array(z.number().int().min(0).max(1_000_000_000)).min(2).max(4),
  first:slot,last:slot,keep:z.number().int().min(1).max(64)
});
export const poolSchema=z.strictObject({
  capacity:z.number().int().min(0).max(42_000_000_000),
  unit:z.enum(["units","credits","seats","tokens","watts"]),
  cells:z.array(allocation).min(1).max(42)
});
export type Pool=z.infer<typeof poolSchema>;

export function poolCells(plan:Plan) {
  return plan.tasks.flatMap(t=>t.turn?.table?[{id:t.id,table:t.turn.table}]:[]);
}

/** No demands are inferred from a stream name, lease duration or
 * physical model. Only show example costs when explicitly requested. */
export function blankPool(cells:Cell[]):Pool {
  return {capacity:cells.length,unit:"units",cells:cells.map(({id,table})=>({
    id,amounts:table.lanes.map(()=>1),first:1,last:1,keep:1
  }))};
}

export function solvePool(cells:Cell[],raw:unknown) {
  const spec=parse(poolSchema,raw);
  const allocations=new Map(spec.cells.map(r=>[r.id,r]));
  if(!cells.length || allocations.size!==spec.cells.length || cells.length!==spec.cells.length)
    invalid("Give exactly one reservation per turn sequence.");
  const menus=cells.map(cell=>{
    const row=allocations.get(cell.id)??invalid("Use the entry task of each turn sequence.");
    if(row.last<row.first)invalid("The latest start must follow or equal the earliest start.");
    const {offers,base}=cellOffers(cell,row);
    return {...row,offers,base};
  });
  const input:Pool={...spec,cells:menus.map(({id,amounts,first,last,keep}):Allocation=>({id,amounts,first,last,keep}))};
  const original=baseline(menus);
  const {meter,complete,points}=frontier(menus);
  const best=points.findIndex(p=>p.peak<=spec.capacity);
  const minimum=complete?Math.min(...points.map(p=>p.peak)):undefined;
  const preferred=best!==-1?best:complete?points.findIndex(p=>p.peak===minimum):-1;
  const status=!complete?"incomplete":best!==-1?"fits":"short";
  return {input,menus,original,points,meter,status,minimum,preferred} as const;
}
export type Solution=ReturnType<typeof solvePool>;

export function atPoint(r:Solution,index:number) {
  if(!Number.isInteger(index)||index<0||!r.points[index])invalid("Choose a completed tradeoff.");
  return r.points[index];
}
export const score=(p:Point)=>({peak:p.peak,end:p.end,orders:p.count.toString()});

export function materialize(solution:Solution,p:Point) {
  const {menus,input}=solution;
  const rows=menus.map(({id,amounts,base,offers},i)=>{
    const {start,offer}=p.pick[i],selected=offers[offer];
    return {id,amounts,start,source:base.orders.length,reserve:selected.reserve,orders:selected.orders};
  });
  const book={...score(p),fits:p.peak<=input.capacity,load:p.load,rows};
  checkCalendar(book,input.capacity);
  return book;
}
export type Calendar=ReturnType<typeof materialize>;

/** Cross-check the imported slot additions separately from the frontier.
 * Engine availability is local. Never put a runtime-specific field into
 * the stored calendar, the proposal digest or a replay comparison. */
export function checkCalendar(book:Calendar,capacity:number) {
  const end=Math.max(...book.rows.map(row=>row.start+row.reserve.length-1));
  if(end!==book.end||book.load.length!==end||Math.max(...book.load)!==book.peak||book.fits!==(book.peak<=capacity))
    invalid("The shared calendar and its summary disagree.");
  const slots=book.load.map((sum,k)=>{
    const amounts=book.rows.map(row=>row.reserve[k+1-row.start]??0);
    const checked=reserveTotal(amounts,capacity);
    if(checked.total!==sum||checked.fits!==(sum<=capacity))
      invalid("The shared calendar and its slot amounts disagree.");
    return checked;
  });
  const pion=slots.filter(s=>s.engine==="pion-wasm").length;
  return {pion,typescript:slots.length-pion};
}

/** Reproduce a peak with one complete order per participating cell.
 * No order needs to witness two different peaks simultaneously. */
export function witness(cells:Cell[],calendar:Calendar,slot:number) {
  if(!Number.isInteger(slot)||slot<1||slot>calendar.end)invalid("Choose one slot on this calendar.");
  return calendar.rows.flatMap(({id,start,reserve,orders,amounts},i)=>{
    const t=slot-start;
    if(t<0||t>=reserve.length)return [];
    const table=cells[i].table;
    const at=(order:number)=>t<table.fixed.length?table.fixed[t]:
      Math.floor(order/table.lanes.length**(t-table.fixed.length))%table.lanes.length;
    const order=orders.find(k=>amounts[at(k)]===reserve[t])??invalid("Missing peak order.");
    return [{id,order,turn:t+1,lane:at(order),amount:reserve[t]}];
  });
}
