/**
 * The system dynamics vocabulary Pipes speaks (ADR 0004).
 *
 * One source for the editor's hover definitions, the API, the MCP tools and
 * docs/systems_glossary.md (generated from this file; a test fails if the two
 * drift). Every definition is written in Pipes' own words. The reference
 * vocabulary is Ford's glossary, cited below; checking each entry against its
 * text term by term is still owed (see the ADR).
 *
 * The term list is closed: an id that is not here is not a Pipes term, and
 * tools refuse it. The category list is open by design: a new category (agent
 * loops, learning loops, evals) is one more entry in TERM_CATEGORIES, and no
 * test counts categories.
 */

export const REFERENCE_VOCABULARY = {
  author: "David N. Ford",
  year: 2019,
  title: "A system dynamics glossary",
  journal: "System Dynamics Review",
  volume: 35,
  issue: 4,
  pages: "369-379",
  doi: "10.1002/sdr.1641",
  citation: "Ford, D. N. (2019). A system dynamics glossary. System Dynamics Review, 35(4), 369-379. https://doi.org/10.1002/sdr.1641"
} as const;

/** Categories group terms in the glossary. Open: add an entry to add a category. */
export const TERM_CATEGORIES = [
  { id: "structure", name: "Structure", description: "The parts a model is drawn with." },
  { id: "feedback", name: "Feedback", description: "Loops, their polarity and which of them is in control." },
  { id: "delay", name: "Delays", description: "Time between a cause and its effect." },
  { id: "accumulation", name: "Accumulation", description: "How stocks fill, drain and come to rest." },
  { id: "behaviour", name: "Behaviour", description: "The shapes a quantity traces over time." },
  { id: "modelling", name: "Modelling", description: "How a model is scoped, drawn and argued about." },
  { id: "decision", name: "Decisions", description: "How the actors inside a system choose what to do." },
  { id: "simulation", name: "Simulation", description: "How a model is computed forward in time." },
  { id: "validation", name: "Validation", description: "How confidence in a model is built." },
  { id: "archetype", name: "System archetypes", description: "Recurring structures with a known story." },
  { id: "composition", name: "Composition", description: "How systems nest inside systems in Pipes." },
  { id: "agent", name: "Agents", description: "Agents as decision rules inside a system." }
] as const;

export type TermCategory = string;

/**
 * Where a term lives in Pipes' engine. `concept` means the term is understood
 * and explained, but no part of the engine computes or enforces it.
 */
export type TermEngine =
  | { kind: "node"; ref: string }
  | { kind: "edge"; ref: string }
  | { kind: "analysis"; ref: string }
  | { kind: "simulation"; ref: string }
  | { kind: "validation"; ref: string }
  | { kind: "template"; ref: string }
  | { kind: "concept"; why: string };

export type Term = {
  id: string;
  name: string;
  aliases: string[];
  category: TermCategory;
  /** One or two sentences, in Pipes' words. */
  definition: string;
  /** How it is drawn or written, when it has a notation. */
  notation?: string;
  related: string[];
  engine: TermEngine;
  /** `ford2019` for the reference vocabulary, `pipes` for Pipes' own extensions. */
  source: "ford2019" | "pipes";
};

type Opts = { aliases?: string[]; notation?: string; related?: string[]; source?: Term["source"] };
const term = (id: string, name: string, category: string, definition: string, engine: TermEngine, opts: Opts = {}): Term => ({
  id,
  name,
  aliases: opts.aliases ?? [],
  category,
  definition,
  notation: opts.notation,
  related: opts.related ?? [],
  engine,
  source: opts.source ?? "ford2019"
});
const concept = (why: string): TermEngine => ({ kind: "concept", why });

export const TERMS: readonly Term[] = [
  // Structure
  term("stock", "Stock", "structure", "A quantity that accumulates: it holds the integral of what flows in minus what flows out, and it is the system's memory of its past.", { kind: "node", ref: "stock" }, { aliases: ["level", "state variable", "accumulation"], notation: "A rectangle.", related: ["flow", "net-flow", "accumulation", "conservation"] }),
  term("flow", "Flow", "structure", "A rate of change that moves material into or out of a stock per unit of time.", { kind: "node", ref: "flow" }, { aliases: ["rate"], notation: "A valve on a double-line pipe.", related: ["stock", "inflow", "outflow", "material-link"] }),
  term("inflow", "Inflow", "structure", "A flow that adds to a stock.", { kind: "analysis", ref: "flow direction into a stock" }, { notation: "A pipe whose arrowhead ends at the stock.", related: ["flow", "outflow", "net-flow"] }),
  term("outflow", "Outflow", "structure", "A flow that drains a stock.", { kind: "analysis", ref: "flow direction out of a stock" }, { notation: "A pipe that leaves the stock.", related: ["flow", "inflow", "net-flow"] }),
  term("cloud", "Source and sink", "structure", "Where material comes from or goes to outside the model boundary. Its contents are not tracked, so it marks an assumption that supply or capacity is unlimited.", { kind: "node", ref: "cloud" }, { aliases: ["source", "sink", "cloud"], notation: "A cloud at the open end of a pipe.", related: ["model-boundary", "flow"] }),
  term("auxiliary", "Auxiliary", "structure", "A variable computed afresh at every moment from other variables. It holds no memory; it breaks a flow's equation into parts people can read.", { kind: "node", ref: "auxiliary" }, { aliases: ["converter", "auxiliary variable"], notation: "A circle, or a bare name.", related: ["constant", "information-link", "table-function"] }),
  term("constant", "Constant", "structure", "A value that does not change during a simulation run. Policies and assumptions are often constants a person can vary between runs.", { kind: "node", ref: "constant" }, { aliases: ["parameter", "exogenous constant"], notation: "A small diamond or a bare name.", related: ["auxiliary", "sensitivity-analysis", "policy"] }),
  term("information-link", "Information link", "structure", "A connection that carries a value to where a decision or calculation uses it. Reading a value does not deplete it, so nothing is conserved along it.", { kind: "edge", ref: "information" }, { aliases: ["connector", "information connection"], notation: "A thin single-line arrow.", related: ["material-link", "causal-link", "bounded-rationality"] }),
  term("material-link", "Material link", "structure", "The pipe that carries a conserved quantity from one stock or cloud to another through a flow. What leaves one end arrives at the other.", { kind: "edge", ref: "material" }, { aliases: ["conserved link", "material connection", "pipe"], notation: "A double-line pipe.", related: ["information-link", "conservation", "flow"] }),
  term("causal-link", "Causal link", "structure", "An arrow saying one variable influences another, with a polarity that says in which direction.", { kind: "edge", ref: "polarity on every edge" }, { aliases: ["causal arrow", "influence"], notation: "An arrow from cause to effect, marked + or -.", related: ["link-polarity", "causal-loop-diagram"] }),
  term("link-polarity", "Link polarity", "structure", "Whether an effect moves the same way as its cause (positive, or s for same) or the opposite way (negative, or o for opposite), all else equal. For a flow into a stock, positive means the flow adds to it.", { kind: "edge", ref: "polarity" }, { aliases: ["polarity", "s and o"], notation: "+ or - (or s and o) near the arrowhead.", related: ["causal-link", "loop-polarity"] }),
  term("causal-loop-diagram", "Causal loop diagram", "structure", "A map of variables joined by causal links, used to show feedback loops without separating stocks from flows.", { kind: "analysis", ref: "causal graph derived from a model" }, { aliases: ["CLD", "influence diagram"], related: ["stock-and-flow-diagram", "feedback-loop"] }),
  term("stock-and-flow-diagram", "Stock and flow diagram", "structure", "A map that draws stocks, the flows that change them and the information that drives the flows, so it can be simulated.", { kind: "node", ref: "the model graph" }, { aliases: ["SFD", "stock flow diagram"], related: ["causal-loop-diagram", "stock", "flow"] }),
  term("variable", "Variable", "structure", "Any named quantity in a model: a stock, a flow, an auxiliary or a constant.", { kind: "node", ref: "any node with a value" }, { related: ["stock", "flow", "auxiliary", "constant"] }),
  term("equation", "Equation", "structure", "The rule that gives a flow or auxiliary its value from the variables linked into it.", { kind: "simulation", ref: "expression" }, { aliases: ["formula"], related: ["unit-consistency", "information-link"] }),
  term("initial-value", "Initial value", "structure", "The amount a stock holds when a simulation starts.", { kind: "simulation", ref: "stock.initial" }, { aliases: ["initial condition"], related: ["stock", "equilibrium"] }),
  term("table-function", "Table function", "structure", "A nonlinear relationship given as a curve through points rather than a formula. Between points the value is interpolated; beyond the ends it holds the end value.", { kind: "simulation", ref: "auxiliary.table" }, { aliases: ["graphical function", "lookup", "lookup table"], notation: "A small curve drawn in the variable.", related: ["nonlinearity", "auxiliary"] }),

  // Feedback
  term("feedback-loop", "Feedback loop", "feedback", "A closed chain of causal links in which a change in one variable comes back, through the others, to affect itself.", { kind: "analysis", ref: "findLoops" }, { aliases: ["loop", "feedback", "closed loop"], related: ["reinforcing-loop", "balancing-loop", "loop-polarity"] }),
  term("reinforcing-loop", "Reinforcing loop", "feedback", "A loop that amplifies change: a rise produces a further rise and a fall a further fall. It has an even number of negative links.", { kind: "analysis", ref: "loop polarity R" }, { aliases: ["positive loop", "positive feedback", "R loop", "self-reinforcing loop"], notation: "R, or +, in the loop's centre with an arrow showing its direction.", related: ["balancing-loop", "exponential-growth", "loop-polarity"] }),
  term("balancing-loop", "Balancing loop", "feedback", "A loop that counteracts change and pulls a variable toward a goal or limit. It has an odd number of negative links.", { kind: "analysis", ref: "loop polarity B" }, { aliases: ["negative loop", "negative feedback", "B loop", "goal-seeking loop"], notation: "B, or -, in the loop's centre with an arrow showing its direction.", related: ["reinforcing-loop", "goal-seeking", "loop-polarity"] }),
  term("loop-polarity", "Loop polarity", "feedback", "Whether a loop reinforces or balances. It is the product of its link polarities: an odd number of negative links makes the loop balancing, an even number makes it reinforcing.", { kind: "analysis", ref: "loopPolarity" }, { related: ["link-polarity", "reinforcing-loop", "balancing-loop"] }),
  term("loop-dominance", "Loop dominance", "feedback", "Which loop, at a given time, accounts for most of a system's behaviour. Pipes measures it as each loop's share of the change in the stocks' net flows.", { kind: "analysis", ref: "loopDominance" }, { aliases: ["dominant loop"], related: ["shift-in-dominance", "feedback-loop"] }),
  term("shift-in-dominance", "Shift in loop dominance", "feedback", "A change over time in which loop is dominant. It is why a system can grow and then level off, or rise and then fall, with no change in its structure.", { kind: "analysis", ref: "dominance phases" }, { aliases: ["dominance shift"], related: ["loop-dominance", "s-shaped-growth", "nonlinearity"] }),
  term("loop-gain", "Loop gain", "feedback", "How strongly a loop passes a change around itself: the product of the sensitivities of its links.", { kind: "analysis", ref: "loop score" }, { related: ["loop-dominance", "feedback-loop"] }),
  term("open-loop", "Open loop", "feedback", "A view of a system in which decisions do not respond to their own consequences. Most real systems are not open loop; models drawn that way miss side effects.", concept("A description of a viewpoint, not a structure to compute."), { aliases: ["open-loop thinking"], related: ["feedback-loop", "endogenous"] }),
  term("algebraic-loop", "Simultaneous equations", "feedback", "A loop of variables that depend on each other at the same instant with no stock in between. It cannot be computed step by step, so Pipes refuses it until a stock or a delay breaks it.", { kind: "validation", ref: "algebraic_loop" }, { aliases: ["algebraic loop", "simultaneity"], related: ["stock", "delay"] }),

  // Delays
  term("delay", "Delay", "delay", "A process whose output lags behind its input. Inside every delay is a stock, which is why delays can create oscillation.", { kind: "edge", ref: "delay" }, { aliases: ["lag", "time delay"], notation: "Two short parallel strokes across a link.", related: ["material-delay", "information-delay", "delay-mark", "time-constant"] }),
  term("delay-mark", "Delay mark", "delay", "The two short strokes drawn across a causal link to say its effect arrives late.", { kind: "edge", ref: "delay" }, { aliases: ["delay marker"], notation: "||", related: ["delay", "causal-link"] }),
  term("material-delay", "Material delay", "delay", "A delay in a flow of conserved material. What is in transit is held inside the delay and counted, so nothing is lost on the way.", { kind: "edge", ref: "delay on a material link" }, { aliases: ["conserved delay", "physical delay"], related: ["information-delay", "pipeline-delay", "conservation"] }),
  term("information-delay", "Information delay", "delay", "A delay in perceiving or reporting a value, such as an average that catches up gradually. Nothing is conserved: the delayed value is a belief about the input.", { kind: "edge", ref: "delay on an information link" }, { aliases: ["perception delay", "smoothing"], related: ["material-delay", "smoothing"] }),
  term("first-order-delay", "First-order delay", "delay", "A delay with one internal stock that drains in proportion to its contents. Its output responds at once to a change and then closes the gap exponentially.", { kind: "simulation", ref: "delay order 1" }, { aliases: ["exponential delay", "delay1"], related: ["third-order-delay", "smoothing", "time-constant"] }),
  term("third-order-delay", "Third-order delay", "delay", "Three first-order delays in a chain, each with a third of the total time. Its output barely moves at first and then rises in an S shape, which suits processes such as shipping or construction.", { kind: "simulation", ref: "delay order 3" }, { aliases: ["delay3", "higher-order delay"], related: ["first-order-delay", "pipeline-delay"] }),
  term("higher-order-delay", "Higher-order delay", "delay", "A delay built from several first-order stages. The more stages, the closer the output comes to a pure time shift of the input.", { kind: "simulation", ref: "delay order 3 or pipeline" }, { related: ["third-order-delay", "pipeline-delay"] }),
  term("pipeline-delay", "Pipeline delay", "delay", "A delay that passes its input through unchanged after a fixed time, like goods on a conveyor. It is the limit of a delay with infinitely many stages.", { kind: "simulation", ref: "delay order pipeline" }, { aliases: ["fixed delay", "infinite-order delay", "conveyor"], related: ["higher-order-delay", "material-delay"] }),
  term("smoothing", "Smoothing", "delay", "Forming a gradually adjusting average of a value, as people do when they perceive a trend. Pipes treats it as a first or third order information delay.", { kind: "simulation", ref: "information delay" }, { aliases: ["exponential smoothing", "smooth", "averaging"], related: ["information-delay", "first-order-delay"] }),
  term("time-constant", "Time constant", "delay", "The characteristic time of a delay or adjustment. For a first-order process, about 63 percent of a step change has passed through after one time constant.", { kind: "edge", ref: "delay.time" }, { aliases: ["average delay time", "delay time"], related: ["adjustment-time", "first-order-delay"] }),
  term("adjustment-time", "Adjustment time", "delay", "How long a decision maker takes to close a gap between a goal and the actual state. The corrective flow is the gap divided by this time.", { kind: "simulation", ref: "equation (gap / time)" }, { aliases: ["adjustment delay"], related: ["time-constant", "goal-seeking", "balancing-loop"] }),

  // Accumulation
  term("accumulation", "Accumulation", "accumulation", "The building up or draining down of a stock as its flows act over time.", { kind: "simulation", ref: "integration" }, { aliases: ["integration"], related: ["stock", "net-flow"] }),
  term("net-flow", "Net flow equation", "accumulation", "A stock's rate of change equals the sum of its inflows minus the sum of its outflows. Integrated over time, it gives the stock's value.", { kind: "simulation", ref: "dStock/dt" }, { aliases: ["net rate", "stock equation", "net flow"], notation: "d(Stock)/dt = Inflows - Outflows", related: ["stock", "inflow", "outflow"] }),
  term("conservation", "Conservation of material", "accumulation", "What a material link carries is neither created nor destroyed on the way: it leaves a stock or a source and arrives in another stock or a sink. Pipes checks the change in stocks against the integrated flows.", { kind: "validation", ref: "conservation property" }, { aliases: ["conservation", "conserved flow"], related: ["material-link", "cloud"] }),
  term("equilibrium", "Equilibrium", "accumulation", "A condition in which every stock's net flow is zero, so nothing changes. Static when the flows themselves are zero, dynamic when inflows and outflows are equal but not zero.", { kind: "analysis", ref: "behaviour mode equilibrium" }, { aliases: ["balance"], related: ["static-equilibrium", "dynamic-equilibrium", "steady-state"] }),
  term("static-equilibrium", "Static equilibrium", "accumulation", "Equilibrium in which every flow is zero.", { kind: "analysis", ref: "equilibrium with zero flows" }, { related: ["equilibrium", "dynamic-equilibrium"] }),
  term("dynamic-equilibrium", "Dynamic equilibrium", "accumulation", "Equilibrium in which material keeps moving, but each stock's inflows exactly match its outflows.", { kind: "analysis", ref: "equilibrium with nonzero flows" }, { related: ["equilibrium", "static-equilibrium"] }),
  term("steady-state", "Steady state", "accumulation", "A condition a system settles into and stays in once its transient behaviour has passed. Often used to mean equilibrium; it can also mean a steady pattern such as a sustained cycle.", { kind: "analysis", ref: "behaviour mode equilibrium" }, { aliases: ["steady state"], related: ["equilibrium", "transient"] }),
  term("transient", "Transient behaviour", "accumulation", "Behaviour on the way from one condition to another, before a steady state is reached.", { kind: "analysis", ref: "behaviour before settling" }, { related: ["steady-state"] }),
  term("initialisation-in-equilibrium", "Initialising in equilibrium", "accumulation", "Starting every stock where its net flow is zero, so any behaviour that follows comes from a deliberate test input rather than from the starting point.", { kind: "simulation", ref: "delays start in equilibrium" }, { aliases: ["equilibrium initialisation"], related: ["equilibrium", "initial-value"] }),

  // Behaviour
  term("behaviour-mode", "Behaviour mode", "behaviour", "A characteristic shape a quantity traces over time, such as growth, goal seeking or oscillation. Each comes from a recognisable feedback structure.", { kind: "analysis", ref: "classifyBehaviour" }, { aliases: ["mode of behaviour", "behavior mode"], related: ["reference-mode", "behaviour-over-time-graph"] }),
  term("exponential-growth", "Exponential growth", "behaviour", "Growth whose rate rises in proportion to the quantity itself, the signature of a dominant reinforcing loop.", { kind: "analysis", ref: "mode growth" }, { aliases: ["compounding"], related: ["reinforcing-loop", "doubling-time"] }),
  term("doubling-time", "Doubling time", "behaviour", "How long an exponentially growing quantity takes to double: about 70 divided by its growth rate in percent per time unit.", concept("Derived by reading a run; not computed as a separate output."), { aliases: ["rule of 70"], related: ["exponential-growth"] }),
  term("goal-seeking", "Goal seeking", "behaviour", "Movement toward a goal or limit that slows as the gap closes, the signature of a dominant balancing loop.", { kind: "analysis", ref: "mode goal_seeking" }, { aliases: ["exponential approach", "asymptotic approach"], related: ["balancing-loop", "adjustment-time"] }),
  term("oscillation", "Oscillation", "behaviour", "Repeated rising and falling around a level, produced by a balancing loop with a significant delay.", { kind: "analysis", ref: "mode oscillation" }, { aliases: ["cycles", "fluctuation"], related: ["balancing-loop", "delay", "overshoot-and-oscillation"] }),
  term("s-shaped-growth", "S-shaped growth", "behaviour", "Growth that starts exponentially and then levels off at a limit, as dominance shifts from a reinforcing loop to a balancing one.", { kind: "analysis", ref: "mode s_shaped" }, { aliases: ["logistic growth", "sigmoid growth"], related: ["shift-in-dominance", "limits-to-growth"] }),
  term("overshoot-and-collapse", "Overshoot and collapse", "behaviour", "Growth that goes past what its carrying capacity can sustain and then falls, because the growth itself eroded the capacity.", { kind: "analysis", ref: "mode overshoot_and_collapse" }, { aliases: ["boom and bust"], related: ["tragedy-of-the-commons", "carrying-capacity"] }),
  term("overshoot-and-oscillation", "Overshoot and oscillation", "behaviour", "Growth that passes its limit and then cycles around it, because the limit acts on the system only after a delay.", { kind: "analysis", ref: "mode overshoot_and_oscillation" }, { related: ["oscillation", "s-shaped-growth", "delay"] }),
  term("carrying-capacity", "Carrying capacity", "behaviour", "The level of a stock that its environment can sustain. A limit that a balancing loop enforces.", { kind: "template", ref: "limits-to-growth" }, { aliases: ["limit", "capacity"], related: ["s-shaped-growth", "overshoot-and-collapse"] }),
  term("reference-mode", "Reference mode", "behaviour", "The pattern over time a model is meant to explain, drawn from data or from the people who know the problem, before the model is built.", { kind: "concept", why: "Stored on a model as a sketch to compare with; not yet scored against runs." }, { aliases: ["reference behaviour pattern"], related: ["behaviour-over-time-graph", "behaviour-mode"] }),
  term("behaviour-over-time-graph", "Behaviour-over-time graph", "behaviour", "A chart of one or more quantities against time. The run view draws one for every simulation.", { kind: "simulation", ref: "run series" }, { aliases: ["BOT graph", "time plot", "graph over time"], related: ["reference-mode", "behaviour-mode"] }),
  term("counterintuitive-behaviour", "Counterintuitive behaviour", "behaviour", "Behaviour that runs against what intuition about the parts would predict, often because of delays, nonlinearities and feedback between them.", concept("A judgement a person makes about a run."), { aliases: ["counter-intuitive behavior"], related: ["policy-resistance", "unintended-consequences"] }),

  // Modelling
  term("endogenous", "Endogenous", "modelling", "Generated inside the model's boundary by its own feedback structure. System dynamics tries to explain behaviour endogenously.", { kind: "analysis", ref: "variables on a loop" }, { aliases: ["endogenous variable", "endogenous point of view"], related: ["exogenous", "model-boundary"] }),
  term("exogenous", "Exogenous", "modelling", "Given from outside the model, not affected by anything inside it. Constants and time-driven inputs are exogenous.", { kind: "analysis", ref: "variables on no loop" }, { aliases: ["exogenous variable", "driver"], related: ["endogenous", "model-boundary"] }),
  term("model-boundary", "Model boundary", "modelling", "The line between what a model computes and what it takes as given. Sources and sinks sit on it.", { kind: "analysis", ref: "boundary chart" }, { aliases: ["boundary"], related: ["boundary-chart", "cloud", "endogenous"] }),
  term("boundary-chart", "Model boundary chart", "modelling", "A table that lists which variables are endogenous, which are exogenous and which were left out on purpose.", { kind: "analysis", ref: "boundaryChart" }, { aliases: ["boundary chart"], related: ["model-boundary", "endogenous", "exogenous"] }),
  term("sector", "Sector", "modelling", "A part of a model that groups the variables of one subsystem, such as production or the workforce.", { kind: "node", ref: "system node" }, { aliases: ["subsystem", "module", "view"], related: ["subsystem-diagram", "system-node"] }),
  term("subsystem-diagram", "Subsystem diagram", "modelling", "A diagram of a model's sectors and the material and information that pass between them, without their inner detail.", { kind: "node", ref: "system nodes and their ports" }, { aliases: ["sector diagram", "subsystem chart"], related: ["sector", "system-node"] }),
  term("mental-model", "Mental model", "modelling", "The picture of a system a person carries and decides by. It is partial and largely implicit; models make it explicit so it can be tested.", concept("Held by people; a model is its explicit form."), { related: ["bounded-rationality", "decision-rule"] }),
  term("dynamic-hypothesis", "Dynamic hypothesis", "modelling", "A proposed explanation of a reference mode in terms of feedback structure, stated so a model can test it.", concept("A claim a model is built to test."), { related: ["reference-mode", "feedback-loop"] }),
  term("aggregation", "Aggregation", "modelling", "Treating many individual items as one stock or flow, such as all employees as a workforce. It is chosen to fit the question, not the data.", { kind: "concept", why: "A modelling choice; the engine computes whatever level of aggregation is drawn." }, { aliases: ["level of aggregation"], related: ["stock", "sector"] }),
  term("purpose", "Model purpose", "modelling", "The question a model is built to answer. Boundary, aggregation and validity are all judged against it.", concept("Recorded as a model's description."), { aliases: ["problem statement"], related: ["model-boundary", "aggregation"] }),
  term("system", "System", "modelling", "A set of parts joined by flows of material and information so that together they produce behaviour none of them produces alone.", { kind: "node", ref: "a model graph" }, { related: ["system-node", "feedback-loop"] }),
  term("structure-behaviour", "Structure drives behaviour", "modelling", "The principle that a system's pattern of behaviour comes from its feedback structure more than from external events.", concept("The principle behind the whole method."), { aliases: ["structure determines behavior"], related: ["endogenous", "feedback-loop"] }),
  term("nonlinearity", "Nonlinearity", "modelling", "A relationship whose strength depends on where the system is. Nonlinearities are why loop dominance can shift.", { kind: "simulation", ref: "table functions and nonlinear equations" }, { aliases: ["nonlinear relationship"], related: ["table-function", "shift-in-dominance"] }),

  // Decisions
  term("policy", "Policy", "decision", "The rule an actor uses to turn information into action. In a model it is the equation of a flow that someone controls.", { kind: "node", ref: "agent node, or a flow equation" }, { aliases: ["decision rule"], related: ["decision-rule", "leverage-point"] }),
  term("decision-rule", "Decision rule", "decision", "The explicit way a decision is made from the information available. Pipes draws it as an agent node that reads its information links and sets a flow or auxiliary.", { kind: "node", ref: "agent" }, { aliases: ["decision function"], related: ["policy", "bounded-rationality", "agent-node"] }),
  term("bounded-rationality", "Bounded rationality", "decision", "Decisions are made with limited information, time and attention, so they can be sensible locally and still produce poor results for the whole system. An agent node sees only its information links.", { kind: "validation", ref: "agent reads only linked inputs" }, { aliases: ["intended rationality"], related: ["decision-rule", "mental-model"] }),
  term("goal", "Goal", "decision", "The state a decision maker is trying to reach. A balancing loop compares it with the actual state.", { kind: "node", ref: "constant or stock" }, { aliases: ["desired state", "target"], related: ["gap", "goal-seeking", "eroding-goals"] }),
  term("gap", "Gap", "decision", "The difference between a goal and the actual state, which drives corrective action.", { kind: "node", ref: "auxiliary" }, { aliases: ["discrepancy", "error"], related: ["goal", "adjustment-time"] }),
  term("leverage-point", "Leverage point", "decision", "A place in a system where a small change produces a large and lasting change in behaviour. Often far from where the symptoms appear.", { kind: "concept", why: "Suggested by loop dominance; judged by people." }, { aliases: ["high leverage"], related: ["policy", "loop-dominance"] }),
  term("policy-resistance", "Policy resistance", "decision", "The tendency of a system to defeat an intervention because other actors' balancing loops push back against it.", { kind: "concept", why: "Seen in runs; not detected automatically." }, { related: ["fixes-that-fail", "unintended-consequences"] }),
  term("unintended-consequences", "Unintended consequences", "decision", "Effects of an action beyond what it was meant to do, often delayed and often working against its purpose.", { kind: "concept", why: "Shown by archetype templates; not detected automatically." }, { aliases: ["side effects"], related: ["fixes-that-fail", "policy-resistance"] }),

  // Simulation
  term("simulation", "Simulation", "simulation", "Computing a model forward in time, step by step, from its stocks' initial values.", { kind: "simulation", ref: "simulate" }, { related: ["time-step", "integration-method"] }),
  term("time-step", "Time step", "simulation", "The interval between computed points, written DT. Smaller steps are more accurate and slower.", { kind: "simulation", ref: "time.dt" }, { aliases: ["DT", "delta time", "solution interval"], related: ["integration-method"] }),
  term("integration-method", "Integration method", "simulation", "How stocks are advanced over one time step. Pipes offers Euler and fourth-order Runge-Kutta.", { kind: "simulation", ref: "method" }, { aliases: ["numerical integration"], related: ["euler", "runge-kutta"] }),
  term("euler", "Euler integration", "simulation", "Advancing each stock by its net flow at the start of the step times DT. Simple and fast, but needs a small DT.", { kind: "simulation", ref: "method euler" }, { aliases: ["Euler's method"], related: ["runge-kutta", "time-step"] }),
  term("runge-kutta", "Runge-Kutta integration", "simulation", "Advancing stocks with a weighted average of net flows sampled four times within the step (RK4). Far more accurate than Euler at the same DT.", { kind: "simulation", ref: "method rk4" }, { aliases: ["RK4", "fourth-order Runge-Kutta"], related: ["euler", "time-step"] }),
  term("unit-consistency", "Unit consistency", "simulation", "Every equation must balance its units, and a flow's unit must be its stock's unit per unit of time. Pipes refuses a model whose units do not balance.", { kind: "validation", ref: "unit_mismatch" }, { aliases: ["dimensional consistency", "units check"], related: ["equation", "flow"] }),
  term("run", "Simulation run", "simulation", "One computation of a model with one set of constants, a time horizon, a step and a method. Pipes runs are seeded and repeat exactly.", { kind: "simulation", ref: "SimulationResult" }, { aliases: ["run"], related: ["simulation", "behaviour-over-time-graph"] }),
  term("time-horizon", "Time horizon", "simulation", "How far ahead a run goes. Long enough to see the delays play out and the policy's side effects arrive.", { kind: "simulation", ref: "time.start and time.stop" }, { aliases: ["horizon", "simulation length"], related: ["run"] }),
  term("test-input", "Test input", "simulation", "A deliberate change, such as a step, pulse or ramp, used to see how a model responds.", { kind: "simulation", ref: "step, pulse and ramp functions" }, { aliases: ["step input", "pulse input", "ramp input"], related: ["equilibrium"] }),
  term("noise", "Noise", "simulation", "Random variation added to an input to test how a model behaves under disturbance. Pipes draws it from the run's seed so runs repeat.", { kind: "simulation", ref: "random()" }, { aliases: ["random disturbance"], related: ["sensitivity-analysis"] }),

  // Validation
  term("validation", "Validation", "validation", "Building confidence that a model is useful for its purpose. No model is valid in general; it is tested until it earns enough trust for the question.", { kind: "validation", ref: "validate" }, { aliases: ["confidence building", "model testing"], related: ["structure-tests", "behaviour-tests"] }),
  term("structure-tests", "Structure tests", "validation", "Checks that the model's parts and equations correspond to how the real system works, including its units and boundary.", { kind: "validation", ref: "validate" }, { aliases: ["structure verification", "structure assessment"], related: ["unit-consistency", "boundary-chart"] }),
  term("behaviour-tests", "Behaviour tests", "validation", "Checks that the model reproduces the reference mode and responds plausibly to tests.", { kind: "analysis", ref: "classifyBehaviour" }, { aliases: ["behavior reproduction"], related: ["reference-mode", "behaviour-mode"] }),
  term("extreme-condition-test", "Extreme condition test", "validation", "Driving inputs to extreme values, such as zero or very large, to check the model still behaves physically: stocks that cannot go negative do not.", { kind: "validation", ref: "extremeConditions" }, { aliases: ["extreme conditions"], related: ["structure-tests", "sensitivity-analysis"] }),
  term("sensitivity-analysis", "Sensitivity analysis", "validation", "Varying uncertain constants to see whether the conclusions change. A policy that works only for one value is fragile.", { kind: "validation", ref: "sensitivity" }, { aliases: ["parameter sensitivity"], related: ["constant", "policy"] }),
  term("dimensional-analysis", "Dimensional analysis", "validation", "Checking that every equation's units balance without fudge factors.", { kind: "validation", ref: "unit_mismatch" }, { related: ["unit-consistency"] }),
  term("integration-error-test", "Integration error test", "validation", "Halving the time step or changing the method to check the results do not depend on how they were computed.", { kind: "validation", ref: "Euler converges toward RK4" }, { aliases: ["DT test"], related: ["time-step", "integration-method"] }),

  // Archetypes
  term("system-archetype", "System archetype", "archetype", "A small feedback structure that recurs in many settings with a known story and a known trap.", { kind: "template", ref: "ARCHETYPES" }, { aliases: ["archetype", "generic structure"], related: ["fixes-that-fail", "limits-to-growth"] }),
  term("fixes-that-fail", "Fixes that fail", "archetype", "A fix relieves a problem quickly, but its side effects slowly feed the problem back, so it returns and calls for more of the same fix.", { kind: "template", ref: "fixes-that-fail" }, { related: ["unintended-consequences", "shifting-the-burden"] }),
  term("shifting-the-burden", "Shifting the burden", "archetype", "A quick symptomatic fix takes pressure off a fundamental solution and wears down the ability to apply it, so dependence on the quick fix grows.", { kind: "template", ref: "shifting-the-burden" }, { aliases: ["addiction"], related: ["fixes-that-fail"] }),
  term("limits-to-growth", "Limits to growth", "archetype", "A reinforcing loop of growth runs into a balancing loop as it approaches a limit, so growth slows and stops.", { kind: "template", ref: "limits-to-growth" }, { aliases: ["limits to success"], related: ["s-shaped-growth", "carrying-capacity"] }),
  term("success-to-the-successful", "Success to the successful", "archetype", "Two activities compete for one resource, and whichever does a little better gets more of it, so the gap between them widens.", { kind: "template", ref: "success-to-the-successful" }, { related: ["reinforcing-loop"] }),
  term("tragedy-of-the-commons", "Tragedy of the commons", "archetype", "Each user of a shared resource gains by using more, and the resource's decline is shared, so together they deplete it.", { kind: "template", ref: "tragedy-of-the-commons" }, { aliases: ["commons"], related: ["overshoot-and-collapse"] }),
  term("escalation", "Escalation", "archetype", "Two parties each respond to the other's position by outdoing it, so both build up without end.", { kind: "template", ref: "escalation" }, { aliases: ["arms race"], related: ["reinforcing-loop"] }),
  term("eroding-goals", "Eroding goals", "archetype", "When a gap persists, the goal is lowered instead of the performance raised, so standards drift down.", { kind: "template", ref: "eroding-goals" }, { aliases: ["drifting goals"], related: ["goal", "gap"] }),
  term("growth-and-underinvestment", "Growth and underinvestment", "archetype", "Growth nears a capacity limit that investment could lift, but investment waits for the shortfall to be obvious, so performance falls and demand with it.", { kind: "template", ref: "growth-and-underinvestment" }, { related: ["limits-to-growth", "eroding-goals"] }),
  term("accidental-adversaries", "Accidental adversaries", "archetype", "Two partners who should help each other each take local actions that, by accident, hold the other back, so the partnership weakens.", { kind: "template", ref: "accidental-adversaries" }, { related: ["escalation", "success-to-the-successful"] }),

  // Composition (Pipes)
  term("system-node", "System node", "composition", "A node that stands for a whole system. It can be opened into its own graph, and it meets the outside only through its ports.", { kind: "node", ref: "system" }, { aliases: ["subsystem node", "module"], related: ["port", "sector"], source: "pipes" }),
  term("port", "Port", "composition", "A typed opening in a system node: an inflow or outflow port carries material to or from a stock inside it, and an information port carries a value in or out.", { kind: "node", ref: "system.ports" }, { aliases: ["interface"], related: ["system-node", "material-link", "information-link"], source: "pipes" }),
  term("flattening", "Flattening", "composition", "Replacing each system node by its inner graph, joined through its ports, so the whole can be checked and simulated as one model.", { kind: "analysis", ref: "flatten" }, { related: ["system-node", "port"], source: "pipes" }),

  // Agents (Pipes)
  term("agent-node", "Agent node", "agent", "A decision rule played by an agent. It reads only its information links and sets one or more flows or auxiliaries. In a simulation it is a fixed formula; in a run it can hand the same inputs to a real agent.", { kind: "node", ref: "agent" }, { aliases: ["agent", "decision maker"], related: ["decision-rule", "bounded-rationality"], source: "pipes" }),
  term("agent-binding", "Agent binding", "agent", "The link from an agent node to the Pipes workflow whose runs play its part outside simulation.", { kind: "node", ref: "agent.binding" }, { related: ["agent-node"], source: "pipes" })
];

const BY_ID = new Map(TERMS.map((t) => [t.id, t]));
const BY_NAME = new Map<string, Term>();
for (const t of TERMS) for (const n of [t.name, ...t.aliases]) if (!BY_NAME.has(n.toLowerCase())) BY_NAME.set(n.toLowerCase(), t);

export function getTerm(id: string): Term | null {
  return BY_ID.get(id) ?? null;
}

/** A term by id, name or alias, case-insensitive. */
export function findTerm(query: string): Term | null {
  const q = String(query ?? "").trim().toLowerCase();
  return BY_ID.get(q) ?? BY_NAME.get(q) ?? null;
}

export function termsIn(category: string): Term[] {
  return TERMS.filter((t) => t.category === category);
}
