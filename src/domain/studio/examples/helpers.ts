import { EDITION, type Book, type Definition, type Link, type Measure, type Part } from "../format";

export const constant = (id: string, name: string, value: number, unit = "1", note?: string): Part =>
  ({ id, name, kind: "constant", value, unit, ...(note ? { note } : {}) });
export const stock = (id: string, name: string, initial: number | string, unit: string, nonNegative = false): Part =>
  ({ id, name, kind: "stock", initial: String(initial), unit, nonNegative });
export const flow = (id: string, name: string, equation: string, unit: string, nonNegative = false): Part =>
  ({ id, name, kind: "flow", equation, unit, nonNegative });
export const read = (id: string, name: string, equation: string, unit = "1"): Part =>
  ({ id, name, kind: "auxiliary", equation, unit });
export const outside = (id = "outside", name = "Environment"): Part => ({ id, name, kind: "cloud" });
export const rule = (id: string, name: string, rule: string, unit = "1"): Part => ({ id, name, kind: "agent", rule, unit });
export const mount = (id: string, name: string, ref = id, settings?: Record<string, number>): Part =>
  ({ id, name, kind: "system", ref, ...(settings ? { settings } : {}) });
export const input = (id: string, name: string, binds = id) => ({ id, name, kind: "info_in" as const, binds });
export const output = (id: string, name: string, binds = id) => ({ id, name, kind: "info_out" as const, binds });
export const wire = (from: string, to: string, label?: string, polarity: Link["polarity"] = "+",
  kind: Link["kind"] = "information", delay?: Link["delay"]): Link =>
  ({ from, to, kind, polarity, ...(label ? { label } : {}), ...(delay ? { delay } : {}) });
export const carry = (from: string, flow: string, to: string, delay?: Link["delay"]): Link[] =>
  [{ from, to: flow, kind: "material" }, { from: flow, to, kind: "material", ...(delay ? { delay } : {}) }];
export const measure = (name: string, path: string, reading: Measure["reading"] = "end", bounds?: Partial<Measure>): Measure =>
  ({ name, path, reading, ...bounds });
export const component = (id: string, name: string, note: string, parts: Part[], links: Link[] = [],
  ports: Definition["ports"] = [], measures: Measure[] = []): Definition => ({ id, name, note, parts, links, ports, measures });
export const book = (stop: number, dt: number, unit: string, ...definitions: Definition[]): Book =>
  ({ format: EDITION, root: definitions[0].id, method: "rk4", time: { start: 0, stop, dt, unit }, seed: 42, definitions });
