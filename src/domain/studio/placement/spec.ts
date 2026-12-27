import { z } from "zod";
import { address, fail } from "../format";
import type { Assembly } from "../assemble";
import { model } from "./model";
import type { Offer } from "./structure";

const nameList = z.array(address).max(48).refine((v) => v.length === new Set(v).size, "Choose each site once.");
const money = z.number().int().nonnegative().max(100_000_000);
const compact = (value: object) => Object.keys(value).length <= 48;
const prices = z.record(address, money).refine(compact);
export const placementSchema = z.strictObject({
  kind: z.enum(["sensor", "actuator"]).default("sensor"),
  check: z.enum(["local", "structural"]).default("local"),
  tolerate: z.union([z.literal(0), z.literal(1)]).default(0),
  budget: money.optional(),
  installed: nameList.default([]), blocked: nameList.default([]),
  prices: prices.default({}),
  scales: z.record(address, z.number().min(1e-12).max(1e15)).refine(compact).default({}),
  settings: z.record(address, z.number()).refine(compact).default({}),
  tick: z.number().int().nonnegative().default(0),
  tolerance: z.number().min(1e-10).max(1e-3).default(1e-7)
});
// An omitted price schedule uses model presets. An explicit empty object
// selects uniform prices, so a partial patch must keep those cases apart.
export const placementPatch = placementSchema.omit({ prices: true }).partial().extend({ prices: prices.optional() });
export type Placement = z.output<typeof placementSchema>;
export const edition = "fabric1.placement.v1";
export function defaultPlacement(a: Assembly): Placement {
  const demo = a.book.root === "tanks" && ["header","east.volume","west.volume"].every((path) => a.variables.get(path)?.part.kind === "stock");
  return placementSchema.parse(demo ? { prices: { header: 1, "east.volume": 3, "west.volume": 4 } } : {});
}

export function prepare(a: Assembly, raw: unknown) {
  const parsed = placementSchema.safeParse(raw);
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Invalid placement.");
  const spec = parsed.data;
  const system = model(a, spec.tick, spec.settings, spec.scales);
  for (const key of [...spec.installed, ...spec.blocked, ...Object.keys(spec.prices)])
    if (!system.states.some((s) => !s.hidden && s.path === key)) fail("Choose a visible stock for " + key + ".");
  if (spec.installed.some((key) => spec.blocked.includes(key))) fail("A site cannot be both installed and blocked.");
  const offers = system.states.map(({ path, hidden }): Offer => ({
    price: spec.prices[path] ?? 1,
    status: hidden || spec.blocked.includes(path) ? "blocked" : spec.installed.includes(path) ? "installed" : "available"
  }));
  return { spec, system, offers };
}
