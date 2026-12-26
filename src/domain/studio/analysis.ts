import type { Assembly } from "./assemble";
import type { Result } from "./evaluate";
import { fail } from "./format";

export function balance(a: Assembly, r: Result, path: string) {
  if (a.variables.get(path)?.part.kind !== "stock") fail("Select a stock.");
  const { series, delayed, times, dt, method } = r.run;
  const stock = series[path];
  function integral(values: number[]) {
    let n = 0;
    for (let i = 0; i < times.length - 1; i++)
      n += (method === "euler" ? values[i] : (values[i] + values[i + 1]) / 2) * dt;
    return n;
  }
  const rows = a.wires.filter((w) => w.kind === "material" && (w.target === path || w.source === path)).map((w) => {
    const incoming = w.target === path;
    const flow = incoming ? w.source : w.target;
    const values = incoming && w.delay ? delayed[w.id] : series[flow];
    if (!values) fail("Missing delivery data for " + w.id + ".");
    const computed = r.run.transfers?.[w.id];
    const sampled = integral(values);
    const sign = incoming ? 1 : -1;
    return { flow, incoming, delayed: !!w.delay, sampled: sign * sampled, delivered: sign * (computed ?? sampled) };
  });
  const change = stock.at(-1)! - stock[0];
  const net = rows.reduce((n, p) => n + p.delivered, 0);
  const sampled = rows.reduce((n, p) => n + p.sampled, 0);
  return { change, net, sampled, residual: change - net, rows };
}

export function csv(a: Assembly, r: Result) {
  // Headers are validated lowercase IDs. No labels, text cells or formulas.
  const columns = [...a.variables.keys()].filter((k) => !!r.run.series[k]);
  const { times, series } = r.run;
  return ["time," + columns.join(","), ...times.map((t, i) => [t, ...columns.map((key) => series[key][i])].join(","))].join("\r\n") + "\r\n";
}

export function extremes(values: number[]) {
  let minimum = 0, maximum = 0;
  values.forEach((v, i) => {
    if (v < values[minimum]) minimum = i;
    if (v > values[maximum]) maximum = i;
  });
  return { minimum, maximum };
}
