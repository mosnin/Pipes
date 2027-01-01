import { fail, join, type TimingRow } from "../format";
import { windowOf, type Program, type SignalRow } from "./resolve";
import { extrema, holds, until, verdict, type Band, type Series } from "./window";

export type Trace = { start:number; dt:number; series:Record<string,ArrayLike<number>> };
export type Cell = Band & { row: TimingRow; from: number; to: number };
export type Tape = ReturnType<typeof monitor>;
export const MAX_CELLS = 1_600_000;

export function signalValue(rule: SignalRow, x: number) {
  if (!Number.isFinite(x)) fail("No finite reading for " + rule.path + ".");
  if (x === rule.limit) return 0;
  const normalized = (rule.op === "gte" ? x - rule.limit : rule.limit - x) / rule.scale;
  if (!Number.isFinite(normalized) || !normalized) fail("Rescale " + rule.id + " to compare these values.");
  return normalized;
}

function combine(row: Exclude<TimingRow,SignalRow>, known: Map<string,Cell>, n:number,
  lower:boolean, first:number, last:number): Series {
  const get = (id: string, direct = true) => known.get(id)![direct === lower ? "low" : "high"];
  const future = lower ? -Infinity : Infinity;
  switch(row.op) {
    case "always": case "eventually":
      return extrema(get(row.input),first,last,row.op === "eventually",future);
    case "until": return until(get(row.left), get(row.right), first,last,future);
    case "not": return get(row.input,false).map((x) => -x);
    case "rise": {
      const other = get(row.input,false);
      return get(row.input).map((v,i) => i ? Math.min(v,-other[i-1]) : v);
    }
    case "and": case "or": case "implies": {
      const a = get(row.left,row.op !== "implies");
      const b = get(row.right);
      const result = new Float64Array(n);
      for (let i=0;i<n;i++) result[i] = row.op === "and" ? Math.min(a[i],b[i]) :
        Math.max(row.op === "implies" ? -a[i] : a[i],b[i]);
      return result;
    }
  }
}

export function monitor(program: Program, trace: Trace, through: number) {
  const n = through + 1;
  if (!Number.isInteger(through) || through < 0 || n * program.contract.rows.length > MAX_CELLS)
    fail("Choose a shorter trace or fewer timing rows.");
  const cells = new Map<string,Cell>();
  let root!: Cell;
  for (const row of program.contract.rows) {
    const [from,to] = windowOf(row,trace.dt);
    if ("path" in row) {
      const signal = trace.series[join(program.scope,row.path)];
      if (!signal || signal.length < n) fail("Missing samples for " + row.path + ".");
      const values = new Float64Array(n);
      for(let i=0;i<n;i++) values[i] = signalValue(row,signal[i]);
      root = { row, from, to, low:values, high:values };
    } else {
      root = { row, from, to, low:combine(row,cells,n,true,from,to), high:combine(row,cells,n,false,from,to) };
    }
    cells.set(row.id,root);
  }
  return { program, trace, through, cells, root };
}

export function describePoint(cell: Band, tick: number) {
  if (tick < 0 || tick >= cell.low.length) return { state:"open" as const, low:null, high:null };
  const a = cell.low[tick], b = cell.high[tick];
  return { state:verdict(a,b), low:Number.isFinite(a) ? a : null, high:Number.isFinite(b) ? b : null };
}

export function runs(cell: Band) {
  const entries: { start:number; stop:number; state:ReturnType<typeof verdict> }[] = [];
  for (let i=0; i<cell.low.length; i++) {
    const state = verdict(cell.low[i],cell.high[i]);
    const last = entries.at(-1);
    if (last && last.state === state) last.stop = i;
    else entries.push({start:i,stop:i,state});
  }
  return entries;
}

// Walk the dependency intervals backwards to find which anchors of an
// implication can affect the root at tick zero. This prevents a trigger
// outside the contract window from being counted as an exercised case.
export function conditions(t: Tape, observe?: (row: string, tick: number, state: ReturnType<typeof verdict>) => void) {
  const n = t.through + 1;
  const reachable = new Map<string,Int32Array>();
  const add = (id: string, first:number, last:number) => {
    if (last < 0 || first >= n || last < first) return;
    if (!reachable.has(id)) reachable.set(id,new Int32Array(n+1));
    const markers = reachable.get(id)!;
    markers[Math.max(first,0)]++;
    markers[Math.min(last+1,n)]--;
  };
  add(t.root.row.id,0,0);
  const result: { id:string; activated:number; pending:number; failed:number; open:number; first?:number; breach?:number }[] = [];
  for (const {row,from,to} of [...t.cells.values()].reverse()) {
    const delta = reachable.get(row.id);
    if ("path" in row) continue;
    const stats: typeof result[number] = {id:row.id,activated:0,pending:0,failed:0,open:0};
    let count = 0;
    for (let i=0;delta && i<n;i++) {
      count += delta[i];
      if (!count) continue;
      if ("input" in row) add(row.input,row.op === "rise" ? i-1 : i+from,i+to);
      else {
        add(row.left,i,row.op === "until" ? i+to-1 : i);
        add(row.right,i+from,i+to);
        if (row.op !== "implies") continue;
        const trigger = t.cells.get(row.left)!;
        const rule = t.cells.get(row.id)!;
        if (holds(trigger.low[i])) {
          stats.activated++;
          observe?.(row.id,i,verdict(rule.low[i],rule.high[i]));
          stats.first ??= i;
          if (!holds(rule.high[i])) { stats.failed++; stats.breach ??= i; }
          else if (!holds(rule.low[i])) stats.open++;
        } else if (holds(trigger.high[i])) stats.pending++;
      }
    }
    if (row.op === "implies") result.push(stats);
    reachable.delete(row.id);
  }
  return result.reverse();
}

type Arrival = { due?:number; observed?:number; elapsed?:number; late?:number; interrupted?:number };

// A successful eventuality can have its most robust sample much later than
// its first confirmed arrival. Keep the two questions separate. Looking
// past the due date is diagnostic and can never repair a failed verdict.
function responseTimes(t:Tape) {
  const n=t.through+1;
  const table=new Map<string,Int32Array>();
  const next=(id:string, positive:boolean, start:number) => {
    if (start>=n) return n;
    const key=(positive ? "+" : "-")+id;
    if (!table.has(key)) {
      const values=t.cells.get(id)!.low;
      const times=new Int32Array(n);
      for(let i=n-1, first=n;i>=0;i--) {
        if (holds(values[i])===positive) first=i;
        times[i]=first;
      }
      table.set(key,times);
    }
    return table.get(key)![start];
  };
  return (id:string,tick:number):Arrival=>{
    const rule=t.cells.get(id)!.row;
    if (rule.op!=="implies") return {};
    const {row,from,to} = t.cells.get(rule.right)!;
    if (row.op!=="eventually" && row.op!=="until") return {};
    const due=tick+to;
    const first=next(row.op==="until" ? row.right : row.input,true,tick+from);
    if (row.op==="until") {
      const end=next(row.left,false,tick);
      if (end<first) {
        // An unresolved guard is not a confirmed interruption.
        return end<=due && !holds(t.cells.get(row.left)!.high[end]) ? {due,interrupted:end} : {due};
      }
    }
    return first<n ? {due,observed:first,elapsed:(first-tick)*t.trace.dt,
      late:Math.max(0,first-due)*t.trace.dt} : {due};
  };
}

// Store a byte per reachable cell, then walk tick first and row second.
// This keeps stable chronological pages without allocating an object for
// every trigger in a long, high-frequency record.
export function activations(t:Tape, name?:string, offset=0, limit=8) {
  const names = [...t.cells.values()].filter(({row})=>row.op==="implies" && (!name || name===row.id)).map(c=>c.row.id);
  const index = new Map(names.map((id,i)=>[id,i]));
  const states = ["open","pass","fail"] as const;
  const grid = new Uint8Array((t.through+1)*names.length);
  let total = 0;
  if (names.length) conditions(t,(row,tick,state)=>{
    const column = index.get(row);
    if (column === undefined) return;
    grid[tick*names.length+column] = state==="pass" ? 2 : state==="fail" ? 3 : 1;
    total++;
  });
  const items: (Arrival & { row:string; tick:number; time:number; state:typeof states[number] })[] = [];
  const arrival=responseTimes(t);
  let seen = 0;
  for (let i=0; i<grid.length && items.length<limit && seen<total; i++) {
    if (!grid[i] || seen++ < offset) continue;
    const tick = Math.floor(i/names.length);
    const row=names[i%names.length];
    items.push({row,tick,time:t.trace.start+tick*t.trace.dt,state:states[grid[i]-1],...arrival(row,tick)});
  }
  return { total, items, ...(total>offset+limit ? {next:offset+limit} : {}) };
}
