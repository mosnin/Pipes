import { z } from "zod";
import { BUILTINS } from "@/domain/dynamics/expr";
import { NODE_ID } from "@/domain/dynamics/normalize";
import { LIMITS, METHODS, POLARITIES, PORT_KINDS } from "@/domain/dynamics/types";
import { WIRE_KINDS } from "@/domain/systemgraph/ports";

export const EDITION = "fabric1.system.v1" as const;
export const BOUNDS = {
  bytes: 245_760, depth: 32, definitions: 256, parts: 1600, links: 4800, samples: 1_500_000, measures: 1600,
  cases: 128, studyWork: 6_000_000
} as const;

export const identifier = z.string().regex(NODE_ID).refine(
  (id) => !BUILTINS.has(id) && !Object.hasOwn(Object.prototype, id),
  "Use a lowercase identifier other than time, dt, pi or a reserved property."
);
const title = (n: number) => z.string().trim().min(1).max(n);
const name = title(120);
const note = title(1000).optional();
const unit = title(80).optional();
const base = { id: identifier, name, note, position: z.strictObject({ x: z.number(), y: z.number() }).optional() };
const expression = title(LIMITS.expression);
const path = (depth: number) => z.string().max(depth * 65).refine((v) => {
  const parts = v.split(".");
  return parts.length <= depth && parts.every((p) => identifier.safeParse(p).success);
}, "Use a path of component identifiers separated by dots.");
export const address = path(BOUNDS.depth + 1);
const endpoint = path(2);
export const delay = z.strictObject({ order: z.union([z.literal(1), z.literal(3), z.literal("pipeline")]), time: z.number().positive() });
const table = z.array(z.tuple([z.number(), z.number()])).min(2).max(64).refine(
  (rows) => rows.every(([x], i) => !i || x > rows[i - 1][0]), "Table inputs must strictly increase."
);
const binding = z.strictObject({ workflowId: title(120), nodeId: title(120).optional() });
const overrides = z.record(address, z.number());
export const partSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("constant"), unit, value: z.number() }),
  z.strictObject({ ...base, kind: z.literal("stock"), unit, initial: expression, nonNegative: z.boolean().optional() }),
  z.strictObject({ ...base, kind: z.literal("auxiliary"), unit, equation: expression, table: table.optional() }),
  z.strictObject({ ...base, kind: z.literal("flow"), unit, equation: expression, nonNegative: z.boolean().optional() }),
  z.strictObject({ ...base, kind: z.literal("agent"), unit, rule: expression, binding: binding.optional() }),
  z.strictObject({ ...base, kind: z.literal("cloud") }),
  z.strictObject({ ...base, kind: z.literal("system"), ref: identifier, settings: overrides.optional() })
]);

export const linkSchema = z.strictObject({
  from: endpoint, to: endpoint,
  kind: z.enum(WIRE_KINDS).default("information"), polarity: z.enum(POLARITIES).optional(),
  delay: delay.optional(), label: title(80).optional()
});
export const portSchema = z.strictObject({
  id: identifier, name, kind: z.enum(PORT_KINDS), binds: endpoint, unit
});

export const READINGS = ["end", "minimum", "maximum", "mean", "change", "integral"] as const;
export const measureSchema = z.strictObject({
  name, path: address, reading: z.enum(READINGS).default("end"),
  from: z.number().optional(), until: z.number().optional(),
  min: z.number().optional(), max: z.number().optional()
});
export const MAX_QUANTITY = 2_147_483_647;
const quantity = z.number().int().nonnegative().max(MAX_QUANTITY);
const pool = z.strictObject({ id: identifier, name, unit: title(80), limit: quantity });
const reservation = z.strictObject({
  pool: identifier, own: z.union([quantity, identifier]), mode: z.enum(["concurrent", "exclusive"]).default("concurrent")
});
export type Pool = z.output<typeof pool>;
export type Reservation = z.output<typeof reservation>;

export const predicate = z.strictObject({
  path: z.union([z.literal(""), address]).default(""), state: identifier, not: z.boolean().optional()
});
const guards = z.array(predicate).min(1).max(64);
const transition = z.strictObject({
  from: identifier, to: identifier, on: identifier, name: name.optional(), external: z.boolean().optional(), when: guards.optional()
});
export const cycleGoals=z.array(address).min(2).max(16);
const countFields={
  event:address, also:z.array(address).min(1).max(7).optional(),
  values:z.number().int().min(2).max(32), mode:z.enum(["wrap","saturate"])
};
function distinctEvents(c:{event:string;also?:string[]}) {
  return !c.also || new Set([c.event,...c.also]).size===1+c.also.length;
}
export const eventCounter=z.strictObject({...countFields,definition:identifier.optional()})
  .refine(distinctEvents,"Choose distinct events to count.");
const counterSchema=z.strictObject({...countFields,id:identifier}).refine(distinctEvents,"Count each event once.");
export type EventCounter=z.output<typeof eventCounter>;
export const protocolSchema = z.strictObject({
  counter:counterSchema.optional(),
  rotation:z.strictObject({id:identifier.refine(v=>v.length<=48),goals:cycleGoals}).optional(),
  initial: identifier.optional(),
  states: z.array(z.strictObject({ id: identifier, name, terminal: z.boolean().optional() })).max(64).default([]),
  transitions: z.array(transition).max(256).default([]),
  sync: z.array(z.strictObject({
    id: identifier, name, members: z.array(endpoint).min(1).max(64), when: guards.optional()
  })).max(128).default([]),
  rules: z.array(z.strictObject({
    id: identifier, name, kind: z.enum(["forbid", "reach", "recover", "eventually", "recur"]), when: guards, after: guards.optional()
  })).max(128).default([]),
  blocks: z.array(z.strictObject({ event: address, when: guards })).max(256).default([])
});
export type Protocol = z.output<typeof protocolSchema>;
export type Predicate = z.output<typeof predicate>;
export type ModeRule = Protocol["rules"][number];

const machinePath = z.union([z.literal(""),address]);
const expectation = z.enum(["fire","block","observe"]);
export const commandSchema = z.union([
  z.strictObject({ event:address, at:z.number(), expect:expectation.default("fire") }),
  z.strictObject({ event:address, after:z.strictObject({event:address,delay:z.number().nonnegative(),each:z.boolean().optional()}), expect:expectation.default("fire") }),
  z.strictObject({ event:address, when:z.strictObject({
    path:address, op:z.enum(["gte","lte"]), threshold:z.union([z.number(),address])
  }), from:z.number().optional(), until:z.number().optional(), repeat:z.boolean().optional(), expect:expectation.default("observe") })
]);
export const couplingSchema = z.strictObject({
  machine:machinePath, state:identifier, parameter:address, value:z.number()
});
export const scenarioSchema = z.strictObject({
  id:identifier, name, note, period:z.number().positive().optional(), couplings:z.array(couplingSchema).max(256).default([]),
  commands:z.array(commandSchema).max(128).default([])
});
export type Scenario = z.output<typeof scenarioSchema>;
export type ScenarioInput = z.input<typeof scenarioSchema>;
export type Command = Scenario["commands"][number];

// A failure model is a monotone Boolean statement for ONE demand or mission.
// Each leaf occurrence is independent unless it explicitly names a shared cause.
// A gate may refer to a local ID or the failure output of a direct subsystem.
const probability=z.number().min(0).max(1);
export const eventSchema=z.strictObject({
  id:identifier, name, note, probability,
  shared:identifier.optional(),
  mitigation:z.strictObject({name, cost:z.number().int().positive().max(1_000_000_000), probability}).optional()
});
export const gateSchema=z.strictObject({
  id:identifier, name, note, threshold:z.number().int().positive().max(128),
  inputs:z.array(endpoint).min(1).max(128)
});
export const faultSchema=z.strictObject({
  basis:title(120), top:identifier, limit:probability.optional(),
  events:z.array(eventSchema).max(128).default([]),
  gates:z.array(gateSchema).max(128).default([])
});
export type FailureModel=z.output<typeof faultSchema>;
export type FailureEvent=z.output<typeof eventSchema>;
export type FailureGate=z.output<typeof gateSchema>;

// Programs are acyclic lists. A row can read only named earlier rows.
// Times are durations on the model clock. Signal paths are definition local.
const interval = { from: z.number().nonnegative(), to: z.number().nonnegative() };
export const timingRow = z.discriminatedUnion("op", [
  z.strictObject({ id:identifier, op:z.enum(["gte","lte"]), path:address, unit:z.string().max(80),
    limit:z.number(), scale:z.number().positive() }),
  z.strictObject({ id:identifier, op:z.enum(["not","rise"]), input:identifier }),
  z.strictObject({ id:identifier, op:z.enum(["and","or","implies"]), left:identifier, right:identifier }),
  z.strictObject({ id:identifier, op:z.enum(["always","eventually"]), input:identifier, ...interval }),
  z.strictObject({ id:identifier, op:z.literal("until"), left:identifier, right:identifier, ...interval })
]);
export const contractSchema = z.strictObject({
  id:identifier, name, timeUnit:z.string().regex(/^[a-z][a-z_]{0,31}$/),
  rows:z.array(timingRow).min(1).max(40)
});
export type TimingRow = z.output<typeof timingRow>;
export type TimingContract = z.output<typeof contractSchema>;

export const intervalSchema=z.strictObject({path:address,lo:z.number(),hi:z.number()})
  .refine(x=>x.lo<x.hi,"Use increasing limits.");
export const operatingSchema=z.strictObject({
  stocks:z.array(intervalSchema).max(128).optional(),inputs:z.array(intervalSchema).max(128).optional(),
  outputs:z.array(intervalSchema).max(128).optional(),tune:intervalSchema.optional()
});
export type Operating=z.infer<typeof operatingSchema>;

// Bounds on installed controls and independent actuator error. Named shared
// limits use the installed values. Pins, by contrast, constrain only the
// requested centres of the commands in a single what-if study.
export const jointControlSchema = z.strictObject({
  path: address, lo: z.number(), hi: z.number(),
  cost: z.number().default(1), tolerance: z.number().nonnegative().default(0)
}).refine(x => x.lo < x.hi, "Use increasing control bounds.");
export const jointSchema = z.strictObject({
  controls: z.array(jointControlSchema).min(1).max(48),
  limits: z.array(z.strictObject({
    name, factors: z.record(address, z.number()), max: z.number()
  })).max(128).default([]),
  euler: z.boolean().default(false)
});
export type Joint = z.output<typeof jointSchema>;

// An optional linear contract on the public information ports of a
// reusable definition. Keep exact rational coefficients when a reviewed
// relationship came from a computed support direction.
const coefficient=z.union([z.number(),z.string().regex(/^-?(?:0|[1-9][0-9]{0,63})(?:\/[1-9][0-9]{0,63})?$/)]);
export const portClause=z.strictObject({
  name,terms:z.record(identifier,coefficient),max:coefficient
});
export const portContract=z.strictObject({
  ranges:z.record(identifier,z.tuple([z.number(),z.number()])),
  requires:z.array(portClause).max(32).optional(),
  provides:z.array(portClause).max(32).optional()
});
export type PortContract=z.infer<typeof portContract>;
export type PortClause=z.infer<typeof portClause>;

// A reusable startup decision is dormant. Simulation must resolve its
// occurrence, validate its signals and replay the whole installed system.
const selection=z.number().int().min(0).max(11);
const rules=z.array(z.tuple([selection,selection])).max(144);
export const modesSchema=z.strictObject({
  format:z.literal("fabric1.modes.v1"),
  sources:z.array(endpoint).min(1).max(12),targets:z.array(endpoint).min(1).max(12),
  broadcast:z.array(selection).max(12),lock:rules,exclude:rules,
  basis:z.array(z.strictObject({path:address,unit:z.string().max(80)})).max(80),
  signals:z.array(z.strictObject({index:z.number().int().min(0).max(79),
    cost:z.number().int().min(0).max(1e9),tolerance:z.number().finite().nonnegative()})).max(12),
  cases:z.array(z.strictObject({values:z.array(z.number().finite()).max(80),
    rank:z.number().int().min(0).max(12**12-1),assignment:z.array(selection).min(1).max(12)})).min(1).max(6)
});
export type Modes=z.infer<typeof modesSchema>;

const definitionSchema = z.strictObject({
  modes:modesSchema.optional(),
  portContract:portContract.optional(),
  joint:jointSchema.optional(),
  operating:operatingSchema.optional(),
  id: identifier, name, note, ports: z.array(portSchema).max(128).default([]),
  parts: z.array(partSchema).max(LIMITS.nodes),
  links: z.array(linkSchema).max(LIMITS.edges).default([]),
  measures: z.array(measureSchema).max(128).default([]),
  reservations: z.array(reservation).max(16).optional(),
  sharedStocks:z.array(z.strictObject({stock:identifier,members:z.array(endpoint).min(1).max(128)})).max(128).optional(),
  protocol: protocolSchema.optional(),
  contracts: z.array(contractSchema).max(32).optional(),
  faults:faultSchema.optional(),
  order: z.array(identifier).max(LIMITS.nodes).optional(),
  annotations: z.array(z.discriminatedUnion("kind", [
    z.strictObject({ ...base, kind: z.literal("loop"), nodes: z.array(address).max(400), polarity: z.enum(["R", "B"]).optional() }),
    z.strictObject({ id: identifier, position: base.position, kind: z.literal("archetype"), archetype: title(160) })
  ])).max(256).optional()
});
export const clockSchema = z.strictObject({
  start: z.number().default(0), stop: z.number(), dt: z.number().positive(),
  unit: z.string().regex(/^[a-z][a-z_]{0,31}$/)
});
const plainSystem = z.strictObject({
  format: z.literal(EDITION),
  root: identifier, time: clockSchema, method: z.enum(METHODS).default("rk4"),
  sampledForcing:z.boolean().optional(),
  seed: z.number().int().nonnegative().default(42),
  pools: z.array(pool).max(16).optional(),
  scenarios: z.array(scenarioSchema).max(24).optional(),
  definitions: z.array(definitionSchema).min(1).max(BOUNDS.definitions)
});
// Alternatives are sealed component snapshots. A source cannot contain
// another design library. The physical definition hierarchy remains recursive.
export const variantSchema=z.strictObject({
  id:identifier, cost:z.number().int().min(0).max(1_000_000_000), model:plainSystem
});
export const slotSchema=z.strictObject({path:address, options:z.array(identifier).min(1).max(16)});
export const familySchema=z.strictObject({
  variants:z.array(variantSchema).max(16), slots:z.array(slotSchema).max(32)
});
// A reusable measurement design, never an actuator command. The operating
// declarations still belong to their individual component definitions.
const sensorSchema=z.strictObject({
  path:address, cuts:z.array(z.number()).min(1).max(10),
  error:z.number().nonnegative().default(0), drift:z.number().nonnegative().default(0),
  cost:z.number().int().min(1).max(100000).default(1)
});
export const adaptiveSchema=z.strictObject({
  sensors:z.array(sensorSchema).max(8),
  horizon:z.number().nonnegative().default(0),
  tolerance:z.number().nonnegative().default(0),
  depth:z.number().int().min(0).max(6).default(4)
});
export type Adaptive=z.output<typeof adaptiveSchema>;
// A signal is a measured independent input. Each control observes only a
// specified subset of the reported bins. Plans travel with the whole study.
// Control definitions and physical limits continue to travel with components.
export const recourseSchema = z.strictObject({
  signals: z.array(z.strictObject({
    path: address, cuts: z.array(z.number()).min(1).max(4),
    error: z.number().nonnegative().default(0),
    drift: z.number().nonnegative().default(0),
    fee: z.number().nonnegative().default(0),
    seenBy: z.array(address).min(1).max(47)
  })).max(5),
  horizon: z.number().nonnegative().default(0),
  budget: z.number().nonnegative().optional(),
  spans: z.record(address, z.number().nonnegative()).default({})
});
export type Recourse = z.output<typeof recourseSchema>;
export const switchingSchema=z.strictObject({
  modes:z.array(z.strictObject({
    id:identifier,
    name:title(60),
    settings:z.record(address,z.number()).refine(s=>Object.keys(s).length<=48,"Use up to 48 settings in a regime."),
    hold:z.number().nonnegative().max(1e6),
    next:z.array(identifier).max(7)
  })).min(2).max(8)
}).superRefine(({modes},ctx)=>{
  const ids=new Set(modes.map(m=>m.id));
  if(ids.size!==modes.length)ctx.addIssue({code:"custom",message:"Use distinct regime identifiers."});
  for(const [index,m] of modes.entries()){
    if(m.hold>0&&m.hold<1e-6)
      ctx.addIssue({code:"custom",path:["modes",index,"hold"],message:"Choose zero or a minimum hold of at least 0.000001."});
    if(new Set(m.next).size!==m.next.length||m.next.some(t=>!ids.has(t)||t===m.id))
      ctx.addIssue({code:"custom",path:["modes",index,"next"],message:"Each handoff must point to a different listed regime, once."});
  }
});
export type Switching=z.output<typeof switchingSchema>;
// Persistent independent rate bounds on the resolved stock and finite lag
// coordinates. Limits refer to deviations from the same nominal trajectory.
export const propagationSchema=z.strictObject({
  loads:z.array(z.strictObject({state:z.string().trim().min(1).max(2400),rate:z.number().nonnegative(),
    limit:z.number().nonnegative().optional()})).min(1).max(96),
  options:z.array(z.strictObject({path:address,to:z.number()})).max(12).default([])
});
export type Propagation=z.output<typeof propagationSchema>;
export const systemSchema=plainSystem.extend({propagation:propagationSchema.optional(),switching:switchingSchema.optional(),family:familySchema.optional(),adaptive:adaptiveSchema.optional(),recourse:recourseSchema.optional()});
export type Family=z.output<typeof familySchema>;
export type Variant=z.output<typeof variantSchema>;
export type Book = z.output<typeof systemSchema>;
export type BookSource = z.input<typeof systemSchema>;
export type Definition = Book["definitions"][number];
export type Part = Definition["parts"][number];
export type Use = Extract<Part, { kind: "system" }>;
export type Element = Exclude<Part, Use>;
export type Link = Definition["links"][number];
export type Measure = Definition["measures"][number];

export class ModelError extends Error {}
export function fail(message: string): never { throw new ModelError(message); }
export const join = (parent: string, child: string) => parent ? parent + "." + child : child;
export const parentOf = (path: string) => path.substring(0, path.lastIndexOf("."));
export const leaf = (path: string) => path.slice(path.lastIndexOf(".") + 1);
export const within = (path: string, parent: string) => !parent || path === parent || path.startsWith(parent + ".");
export const unprefix = (path: string, parent: string) => parent ? path.slice(parent.length + 1) : path;

export function readBook(input: unknown): Book {
  let raw: string;
  try { raw = JSON.stringify(input); } catch { fail("Use plain JSON."); }
  if (!raw || new TextEncoder().encode(raw).length > BOUNDS.bytes) fail("Use a system file up to " + BOUNDS.bytes + " bytes.");
  const result = systemSchema.safeParse(input);
  if (!result.success) fail(result.error.issues.slice(0, 4).map((issue) =>
    [issue.path.join("."), issue.message].filter(Boolean).join(" · ")).join(" / "));
  const book = result.data;
  const { start, stop, dt } = book.time;
  const steps = (stop - start) / dt;
  if (!(steps >= 1 && steps <= LIMITS.steps && start + dt > start && stop - dt < stop))
    fail("Choose a finite horizon of 1 to " + LIMITS.steps + " steps.");
  return book;
}
