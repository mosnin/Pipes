import type { Assembly } from "../assemble";
import { fail, join, type TimingContract, type TimingRow } from "../format";

export type SignalRow = Extract<TimingRow, { path: string }>;
export type Program = {
  scope: string; path: string; contract: TimingContract; horizon: number;
  inputs: string[];
};

export function operands(row: TimingRow): string[] {
  return "path" in row ? [] : "input" in row ? [row.input] : [row.left,row.right];
}

export function windowOf(row: TimingRow, dt: number) {
  if (!("from" in row)) return [0,0];
  const first = Math.ceil(row.from/dt - 1e-8), last = Math.floor(row.to/dt + 1e-8);
  if (!Number.isSafeInteger(last) || last > 1_000_000_000 || row.from > row.to || first > last)
    fail("Give " + row.id + " a time interval containing at least one sample on this clock.");
  return [Math.max(first,0),last];
}

export function resolveContract(a: Assembly, scope: string, contract: TimingContract): Program {
  const path = join(scope,contract.id);
  const { unit, dt } = a.book.time;
  if (contract.timeUnit !== unit) fail("Use the model time unit " + unit + " in " + path + ".");
  const known = new Set<string>(), inputs = new Set<string>();
  const active = new Set([contract.rows.at(-1)!.id]);
  const horizons = new Map<string,number>();
  for (const row of contract.rows) {
    if (known.has(row.id)) fail("Use distinct row names in " + path + ".");
    const names = operands(row);
    for (const name of names) if (!known.has(name)) fail("Put " + name + " before " + row.id + " in " + path + ".");
    if ("path" in row) {
      const signal = join(scope,row.path);
      const part = a.variables.get(signal)?.part;
      if (!part || part.kind === "cloud") fail("Choose a numerical signal for " + row.id + " at " + signal + ".");
      const expected = "unit" in part ? part.unit ?? "" : "";
      if (row.unit !== expected) fail("Check the unit of " + signal + " in " + path + ". Expected " + (expected || "an empty unit") + ".");
      inputs.add(signal);
    }
    known.add(row.id);
    const end = windowOf(row,dt)[1];
    const dependency = (id:string) => horizons.get(id)!;
    const horizon = row.op === "until" ?
      Math.max(end ? end - 1 + dependency(row.left) : 0, end + dependency(row.right)) :
      end + Math.max(0,...names.map(dependency));
    horizons.set(row.id,horizon);
  }
  for (let i = contract.rows.length - 1; i >= 0; i--) {
    const row = contract.rows[i];
    if (!active.has(row.id)) fail("Connect " + row.id + " to the final rule in " + path + " or remove it.");
    for (const child of operands(row)) active.add(child);
  }
  return { scope, path, contract, inputs:[...inputs], horizon:horizons.get(contract.rows.at(-1)!.id)! };
}

export function timingPrograms(a: Assembly) {
  const programs: Program[] = [];
  let count = 0;
  for (const [scope,context] of a.scopes) {
    const names = new Set<string>();
    for (const spec of context.definition.contracts ?? []) {
      if (names.has(spec.id)) fail("Give each timing contract in " + context.name + " a distinct ID.");
      names.add(spec.id);
      count += spec.rows.length;
      if (count > 1600 || programs.length >= 128) fail("Use at most 128 expanded contracts with 1600 total rows.");
      programs.push(resolveContract(a,scope,spec));
    }
  }
  return programs;
}
