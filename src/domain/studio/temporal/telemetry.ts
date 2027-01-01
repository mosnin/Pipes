import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import type { Result } from "../evaluate";
import { address, fail } from "../format";
import { releaseId } from "../release";
import type { Trace } from "./monitor";
import type { Program } from "./resolve";

export const traceLimit = 4 * 1024 * 1024;
const valuesLimit = 160_000;
const format = "fabric1.timed-signals.v1";
const payload = z.strictObject({
  format:z.literal(format), source:z.string().regex(/^fs_[a-f0-9]{64}$/),
  origin:z.enum(["measured","simulated"]),
  start:z.number(), dt:z.number().positive(), unit:z.string().min(1).max(32),
  signals:z.array(z.strictObject({
    path:address, unit:z.string().max(80), values:z.array(z.number()).min(1).max(20001)
  })).min(1).max(1600)
});
export type TraceFile = z.output<typeof payload>;
export type TimedInput = Trace & { through:number; origin:TraceFile["origin"]; source:string };

export function signals(programs:Program[]) {
  const units = new Map<string,string>();
  for (const p of programs) for (const row of p.contract.rows) {
    if ("path" in row) units.set(p.scope ? p.scope + "." + row.path : row.path,row.unit);
  }
  return [...units.entries()].sort(([a],[b])=>a<b ? -1 : a>b ? 1 : 0);
}

export function simulationInput(a: Assembly, result: Result, source: string): TimedInput {
  const { times, dt, series } = result.run;
  return {source, origin:"simulated", start:a.book.time.start, dt, series, through:times.length-1};
}

export async function inspectFile(a: Assembly, input:unknown): Promise<TimedInput> {
  if (!a.timing?.length) fail("Add a timing contract before loading signals.");
  const result = payload.safeParse(input);
  if (!result.success) fail("Choose a timed signals file with finite, uniformly sampled columns.");
  const { source, origin, start, dt, unit, signals:rows } = result.data;
  if (source !== await releaseId(a.book)) fail("Use the exact model release that owns these signals.");
  const time = a.book.time;
  if (start !== time.start || dt !== time.dt || unit !== time.unit)
    fail("Use the same start, time step and time unit as the model.");
  const columns = signals(a.timing);
  const n = rows[0].values.length;
  if (n > 1+Math.round((time.stop-start)/dt) || rows.length*n > valuesLimit)
    fail("Check the trace length against the model horizon and the 160,000 value limit.");
  if (rows.length !== columns.length) fail("Supply exactly the signals used by the timing contracts.");
  const series: Record<string,number[]> = Object.create(null);
  const required = new Map(columns);
  for (const row of rows) {
    if (required.get(row.path)!==row.unit || !required.delete(row.path))
      fail("Check the signal path, unit or duplicate entry for " + row.path + ".");
    if (row.values.length !== n) fail("Align each column to the same number of samples.");
    series[row.path] = row.values;
  }
  return { source, origin, start, dt, series, through:n-1 };
}

export async function importTrace(a: Assembly, text:string) {
  if (text.length>traceLimit || new TextEncoder().encode(text).length>traceLimit) fail("Use a file of up to 4 MiB.");
  let input:unknown;
  try { input = JSON.parse(text); } catch { fail("Choose a JSON timed signals file."); }
  return inspectFile(a,input);
}

export function traceFile(a: Assembly, data: TimedInput, through=data.through): TraceFile {
  if (!a.timing?.length) fail("Choose a model with timing contracts.");
  if (data.dt !== a.book.time.dt || data.start !== a.book.time.start)
    fail("Select the original model clock to export signals.");
  if (!Number.isInteger(through) || through<0 || through>data.through) fail("Choose an observed sample.");
  const columns = signals(a.timing);
  if (columns.length * (through+1) > valuesLimit) fail("Shorten the prefix to at most 160,000 exported values.");
  const rows=columns.map(([path,unit])=>({path,unit,values:Array.from(data.series[path]).slice(0,through+1)}));
  const result:TraceFile = {format, source:data.source, origin:data.origin, start:data.start, dt:data.dt, unit:a.book.time.unit, signals:rows};
  if (new TextEncoder().encode(JSON.stringify(result)).length>traceLimit) fail("Shorten the prefix to fit a 4 MiB file.");
  return result;
}

/** Bind only the observations requested. A suffix cannot affect an earlier reading. */
export async function traceId(a:Assembly, trace: TimedInput, through:number) {
  const columns = signals(a.timing ?? []);
  const digests:string[] = [];
  for (const [key] of columns) {
    const values = trace.series[key];
    digests.push(await sha256Hex(canonicalJson(Array.from({length:through+1},(_,i)=>values[i]))));
  }
  return "ft_" + await sha256Hex(canonicalJson([format,trace.source,trace.origin,trace.start,trace.dt,through,columns,digests]));
}
