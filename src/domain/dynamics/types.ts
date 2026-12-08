/**
 * The system graph (ADR 0004): a stock and flow model whose links also carry
 * causal polarity, so one graph is both the stock and flow diagram and the
 * causal loop diagram. Everything here is plain data; the engine modules that
 * read it are pure functions with no clock, no randomness beyond the seed and
 * no I/O, so evals can run a model many times and get the same answer.
 */

export const GRAPH_VERSION = "pipes_dynamics_v1" as const;

export const NODE_KINDS = ["stock", "flow", "auxiliary", "constant", "cloud", "agent", "system"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const EDGE_KINDS = ["material", "information"] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const POLARITIES = ["+", "-", "?"] as const;
export type Polarity = (typeof POLARITIES)[number];

export const DELAY_ORDERS = [1, 3, "pipeline"] as const;
export type DelayOrder = (typeof DELAY_ORDERS)[number];

export const PORT_KINDS = ["inflow", "outflow", "info_in", "info_out"] as const;
export type PortKind = (typeof PORT_KINDS)[number];

export const METHODS = ["euler", "rk4"] as const;
export type IntegrationMethod = (typeof METHODS)[number];

/** A delay on a link: its order and its time constant, in the model's time unit. */
export type DelaySpec = { order: DelayOrder; time: number };

export type Position = { x: number; y: number };

type Base = { id: string; name: string; position?: Position; note?: string };

export type StockNode = Base & {
  kind: "stock";
  unit?: string;
  /** An expression over constants and other stocks' initial values. */
  initial: string;
  /** The extreme condition test warns when a stock marked this way goes below zero. */
  nonNegative?: boolean;
};

export type FlowNode = Base & {
  kind: "flow";
  unit?: string;
  equation: string;
  /** A uniflow: its value is clamped at zero, so it never runs backwards. */
  nonNegative?: boolean;
};

export type TablePoint = [number, number];

export type AuxiliaryNode = Base & {
  kind: "auxiliary";
  unit?: string;
  equation: string;
  /** A table function: the equation gives x, the table gives the value. */
  table?: TablePoint[];
};

export type ConstantNode = Base & { kind: "constant"; unit?: string; value: number };

export type CloudNode = Base & { kind: "cloud" };

/**
 * A decision rule played by an agent. It reads only its information links and
 * sets the flows or auxiliaries it links to. In simulation `rule` is the
 * deterministic stand-in; `binding` names the workflow that plays it for real.
 */
export type AgentNode = Base & {
  kind: "agent";
  unit?: string;
  rule: string;
  binding?: { workflowId: string; nodeId?: string };
};

/**
 * A port on a system node. Material ports bind to a stock inside the system:
 * an outer flow fills (`inflow`) or drains (`outflow`) that stock. `info_out`
 * exposes any inner variable; `info_in` feeds an inner auxiliary, replacing its
 * equation with the value linked in from outside.
 */
export type Port = { id: string; kind: PortKind; name: string; unit?: string; binds: string };

/** A whole system, closed behind typed ports and expandable into its own graph. */
export type SystemNode = Base & { kind: "system"; ports: Port[]; graph?: SystemGraph };

export type GraphNode = StockNode | FlowNode | AuxiliaryNode | ConstantNode | CloudNode | AgentNode | SystemNode;

export type GraphEdge = {
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
  /** The port on `from` or `to` when that end is a system node. */
  fromPort?: string;
  toPort?: string;
  /** Declared polarity on an information link. Material links take theirs from direction. */
  polarity?: Polarity;
  delay?: DelaySpec;
};

/** A labelled loop or an archetype marker. Advisory: drawn, checked against the finder, never simulated. */
export type Annotation =
  | { id: string; kind: "loop"; name: string; nodes: string[]; polarity?: "R" | "B"; position?: Position }
  | { id: string; kind: "archetype"; archetype: string; position?: Position };

export type TimeSpec = { start: number; stop: number; dt: number; unit: string };

export type SystemGraph = {
  version: typeof GRAPH_VERSION;
  time: TimeSpec;
  method: IntegrationMethod;
  seed: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  annotations: Annotation[];
};

export type Problem = {
  code: string;
  message: string;
  severity: "error" | "warning";
  nodeId?: string;
  edgeId?: string;
};

export const LIMITS = {
  nodes: 400,
  edges: 1200,
  steps: 20000,
  loops: 400,
  loopLength: 24,
  nesting: 6,
  expression: 2000
} as const;
