# ADR 0004: System dynamics: systems, loops and agent graphs

Status: accepted, built (slice 1 of the system graph).

## Context

Pipes stores workflows (procedures an agent walks step by step) and loops
(standing objectives that run a pinned workflow version, docs/loops.md). Teams
also need to say *why* a loop behaves the way it does: what accumulates, what
feeds back on what, where the delays are, and which feedback is in control.
That is the vocabulary of system dynamics. The owner asked for every standard
term of the field to be usable inside Pipes, and set the direction that Pipes
becomes a system graph: systems that contain systems, observed and evaluated,
all the way down.

The reference vocabulary is David N. Ford, "A system dynamics glossary",
System Dynamics Review 35(4):369-379, 2019, doi:10.1002/sdr.1641. The System
Dynamics Society says it is free to use with citation, but both Wiley and
systemdynamics.org sit behind bot checks, and we did not try to get past
them. The vocabulary was built from the field's standard terms and open
sources, and every definition is written in Pipes' own words.

**Owed:** a term-by-term check of `src/domain/dynamics/vocabulary.ts` against
Ford's text (names, aliases, and that no definition says something the
glossary would contradict). The owner can paste or upload the PDF; the check
then edits the vocabulary file and regenerates the glossary.

## Decision

### Three graph kinds, one engine

| Kind | What it is | Where it lives |
|---|---|---|
| **System** | A stock and flow model whose links also carry causal polarity, so one graph is both the stock and flow diagram and the causal loop diagram. Stored as a *system model* (document kind `system_model`), because "system" already names a workflow in Pipes' code and URLs. | `src/domain/dynamics/`, `/models` |
| **Loop** | The existing versioned objective (docs/loops.md). A loop is a balancing feedback loop by construction (below). A system model can name the loop it explains (`loopId`), so the loop's feedback structure is drawn and simulated beside it. | `src/domain/loops/` (unchanged) |
| **Agent graph** | A system model with agent nodes in it: each agent is a decision rule that reads its information links and sets flows or auxiliaries. | `agent` nodes in the same graph |

A system node (`kind: "system"`) holds a whole system behind typed ports:
`inflow` and `outflow` ports bind a stock inside, `info_in` feeds an
auxiliary inside, `info_out` exposes any inner variable. It may carry its
inner graph, and systems nest up to six deep. `flatten` replaces each expanded
system node by its inner graph joined through its ports, so everything below
(validation, loops, simulation, dominance) runs on one flat model. A system
node with no inner graph is a black box: drawn and linked, never simulated.
This is the seam the recursive system graph builds on.

### How system dynamics maps onto Pipes

- **A loop is a balancing loop.** Its objective is the goal, its measures are
  the perceived state (read on a schedule, so with an information delay), the
  gap between them is what a run acts on, and the pinned workflow version is
  the decision rule that sets the corrective flow. Triggers are the sampling
  interval, autonomy says whether a person closes the loop. Measure direction
  `up`, `down`, `at_most` and `at_least` is goal seeking toward a target.
- **A workflow is a decision rule, not a model.** Steps and pipes are a
  procedure. In a system model a workflow appears as the binding of an agent
  node: one run of it is one decision. The workflow node type `Loop` means
  iteration, not feedback; the glossary's "feedback loop" never refers to it.
- **A run of a workflow is a discrete decision; a simulation is continuous.**
  Simulation stands an agent's `rule` in for its real runs. Outside
  simulation, `agentObservation` gives the bound workflow exactly what the
  agent node can see, so the real agent decides from the same information.
- **Pipes' memory is a stock of knowledge;** connections and rails are
  boundary conditions. These are named here so later slices use the same
  words, and are not modelled yet.

### The engine

Pure, deterministic, no I/O and no clock, so evals and causal discovery can run
a model many times and get the same answer:

- `normalizeGraph` reads untrusted JSON and refuses rather than repairs,
  naming every problem (closed node, link, port and delay vocabularies).
- `compile` checks the model as system dynamics and compiles it.
- `findLoops` reads the causal graph off the model (information links as
  drawn; each flow's effect on its stocks, + into and - out of) and enumerates
  elementary cycles with Johnson's algorithm, capped at 400 loops of length 24.
  Loop polarity is the product of its link polarities. Links drawn without a
  polarity are signed from the run (`inferPolarities`) when the model runs.
- `simulate` runs Euler or RK4 at a fixed step, seeded. Delays sit on links:
  first and third order (hidden stocks) and pipeline (a pure time shift), on
  information links (smoothing) or material links (the material in transit is
  held and counted). Table functions interpolate and hold their ends.
- `createStepper` is one step of that: (state, inputs, dt) to (next state,
  outputs), where the state is plain data (stocks, hidden delay stages and
  pipeline histories) and inputs replace a variable for the step or add a rate
  to a stock. `simulate` is a loop over it, and so is the system graph adapter
  (`src/domain/systemgraph/from_dynamics.ts`), which is how a model with
  delays or outflow ports becomes a system that steps exactly as it simulates.
- `loopDominance` follows the "loops that matter" method: each link's share
  of the change in its target, multiplied around the loop, normalised over all
  loops, averaged over windows; a change of dominant loop is a shift in
  dominance.
- `classifyBehaviour` names a series' mode (growth, goal seeking,
  oscillation, S-shaped, overshoot and collapse, overshoot and oscillation,
  equilibrium) or says unclassified.
- `extremeConditions` and `sensitivity` run the model with constants changed.

### What is enforced and what is advisory

| Rule | Enforced (refuses) | Advisory (warns) |
|---|---|---|
| Graph shape: known kinds, ids, references, ports, delays, numbers | On every write and every tool call | |
| A flow runs from exactly one stock or cloud to exactly one stock or cloud, not cloud to cloud | Simulation | |
| A material link joins a stock or cloud to a flow and does not change units | Simulation | |
| Unit consistency: equations balance, a flow is its stock's unit per time | Simulation, where units are declared | Variables with no unit are not checked, and said so |
| No loop of simultaneous equations without a stock or delay in it | Simulation | |
| An equation reads only variables linked into it | Simulation | A link the equation does not read |
| Bounded rationality: an agent's rule reads only its information links; an agent sets a flow or auxiliary | Simulation | |
| Only flows change a stock | Simulation | |
| Link polarity | | Unknown polarity; a mark the run contradicts |
| DT small enough for the delays | | When dt is over half a delay stage |
| Loop and archetype annotations | | Drawn; the template tests check them against the finder |
| Extreme conditions, sensitivity | | Reported on request |

A model with errors is still saved, so a person can draw it in stages; it is
not simulated until the errors are gone. Reads report every problem.

### Vocabulary

`src/domain/dynamics/vocabulary.ts` is the one source for the editor's hover
definitions, the API, the MCP tools and `docs/systems_glossary.md` (generated
by `npx tsx scripts/systems-glossary.mts`; a test fails when they drift).
Terms are closed: a tool refuses an id that is not one. Categories are open: a
new category (agent loops, learning loops, evals) is one more entry in
`TERM_CATEGORIES`, and no test counts them. Each term says where the engine
uses it, or that it is a concept explained but not computed.

### Surfaces and permissions

- Stored models: `workflows.view` to read, `workflows.edit` to create, change
  and delete, for people and agents alike. Writes are compare and set on `rev`
  and audited (`model.created`, `model.updated`, `model.deleted`).
- Analysis and simulation are reads: they compute and store nothing.
- MCP tools, declared in the Admetos manifest with their effect: reads are
  `get_glossary`, `list_model_templates`, `list_models`, `get_model`,
  `check_model`, `simulate_model`, `explain_model`, `get_agent_observation`;
  writes are `create_model` and `update_model`; `delete_model` is
  destructive.
- The editor at `/models/{id}` draws standard notation: stocks as boxes, flows
  as valves on pipes, clouds at open ends, links with + or - and a delay mark,
  loops labelled R or B with their direction. The run view draws the
  behaviour-over-time graph with the dominant loop marked.

## Consequences

- One engine serves people, agents and later evals; a test holds the engine
  pure (a run leaves its input untouched).
- System dynamics terms that are judgements (mental model, leverage point,
  policy resistance) are explained, not computed. The glossary says which.
- Polarity inferred from a run is local: a link whose effect changes sign
  (regrowth against a carrying capacity) is signed by the first sample that
  moves. A nonlinear link should be marked `?` and read from the run.
- Loop dominance is an estimate over windows, not a proof; with hundreds of
  loops the cap means the shares are of the loops found.
- Nesting is flattened for analysis, so a nested system cannot yet keep its
  own time step or integration method.
