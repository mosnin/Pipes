import { join } from "../format";
import { describePoint, type Tape } from "./monitor";
import { sample, type Series } from "./window";

type Side = "low"|"high";
type Cursor = { id: string; tick:number; side:Side };
type Evidence = Cursor & ReturnType<typeof describePoint> & {
  time:number; value?:number; limit?:number; path?:string; unit?:string;
  finish?:number; pending?:boolean;
};
const flip = (s:Side):Side => s === "low" ? "high" : "low";
const future = (s:Side) => s === "low" ? -Infinity : Infinity;
const prefer = (a:number,b:number,most:boolean) => !Object.is(a,most ? Math.max(a,b) : Math.min(a,b));

function extreme(series: Series, first:number, last:number, most:boolean, side:Side) {
  let at = first, value = sample(series,first,future(side));
  for (let i=first+1; i<=Math.min(last,series.length);i++) {
    const v = sample(series,i,future(side));
    if (prefer(value,v,most)) { at=i; value=v; }
  }
  return at;
}

function completion(guard: Series, goal: Series, start:number, from:number, to:number, side: Side) {
  const n=guard.length, missing=future(side);
  let critical=start, safe=Infinity, viaGuard=false, finish=start+from, best=-Infinity, tick=finish;
  for (let j=start; j<=Math.min(n,start+to);j++) {
    const rhs = sample(goal,j,missing);
    const current = Math.min(safe,rhs);
    if (j >= start+from && (j === start+from || prefer(best,current,true))) {
      best=current; finish=j; viaGuard=!Object.is(rhs,current);
      tick=viaGuard ? critical : j;
    }
    const v = sample(guard,j,missing);
    if (prefer(safe,v,false)) { critical=j; safe=v; }
  }
  if (start+from>n && prefer(missing,safe,false)) {
    viaGuard=true; tick=critical;
  }
  return { finish,tick,viaGuard };
}

/** Follow one tight bound. Equal alternatives choose the earliest time.
 * A future sample is marked pending, even if the caller supplied more data. */
export function explain(t:Tape, id = t.root.row.id, tick = 0, requested?: Side) {
  const chain: Evidence[] = [];
  const root = t.cells.get(id);
  if (!root || !Number.isInteger(tick) || tick < 0 || tick > t.through) throw new Error("Choose a timing row and an observed sample.");
  let side:Side = requested ?? (describePoint(root,tick).state === "fail" ? "high" : "low");
  for (;;) {
    const cell = t.cells.get(id)!;
    const point: Evidence = {id,tick,time:t.trace.start+tick*t.trace.dt,side,...describePoint(cell,tick)};
    chain.push(point);
    if (tick > t.through) { point.pending=true; break; }
    const {row,from,to} = cell;
    if ("path" in row) {
      const path = join(t.program.scope,row.path);
      point.path=path; point.limit=row.limit; point.unit=row.unit; point.value=t.trace.series[path][tick];
      break;
    }
    const get = (key:string, opposite=false) => t.cells.get(key)![opposite ? flip(side) : side];
    switch (row.op) {
      case "not": side=flip(side); id=row.input; break;
      case "rise":
        if (tick && prefer(get(row.input)[tick],-get(row.input,true)[tick-1],false)) { side=flip(side); tick--; }
        id=row.input; break;
      case "and": case "or": case "implies": {
        const invert=row.op==="implies";
        const left=get(row.left,invert)[tick];
        // When an implication fails and both branches tie, show the
        // unfulfilled obligation instead of the negated trigger.
        const right=get(row.right)[tick];
        if (prefer(invert ? -left : left, right,row.op!=="and") ||
            (invert && point.state==="fail" && Object.is(-left,right))) id=row.right;
        else {id=row.left; if (invert) side=flip(side);}
        break;
      }
      case "always": case "eventually":
        id=row.input; tick=extreme(get(id),tick+from,tick+to,row.op==="eventually",side); break;
      case "until": {
        const chosen=completion(get(row.left),get(row.right),tick,from,to,side);
        id=chosen.viaGuard ? row.left : row.right;
        tick=chosen.tick;
        point.finish=chosen.finish;
        break;
      }
    }
  }
  return chain;
}
