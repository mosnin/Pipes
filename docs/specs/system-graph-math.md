# The system graph: formal model

Status: specification, 2026-12-08. Thesis: [docs/vision/system-graph.md](../vision/system-graph.md).
Sources and their status: [docs/research/systems-theory.md](../research/systems-theory.md)
(cited here as "dossier §n"). Build order: [docs/roadmap/system-graph.md](../roadmap/system-graph.md).

Every formula below names the engine module that implements it and the test
that proves it. Modules that do not exist yet are planned in the roadmap; the
slice that builds each is given as **(S<n>)**. Property tests use fast-check
with the seed `20261208` so a failure reproduces.

The system dynamics layer (stocks, flows, auxiliaries, delays, polarity, loop
finding, loop scores, behaviour modes, simulation, validation, archetypes) is
ADR 0004 in `src/domain/dynamics/` (S1). This spec builds on it and does not
redefine it.

## Notation

Plain words first, symbols second. `X × Y` is the set of pairs. `f: A → B` is a
function from A to B. `Σ` is a sum, `E[·]` an expected value, `P(·)` a
probability. A **trajectory** is the sequence of states a system passes through.
An **interval** always means a stated level of confidence, 95% unless said.

---

## 1. Ports and flows

A **port type** is a tuple `p = (name, kind, unit, schema)`:

- `kind ∈ {material, information, control, evaluation}`;
- `unit` is a dimension vector over base units (for example `tasks`,
  `USD`, `seconds`, `runs`), so `tasks/second` is `{tasks: 1, seconds: −1}`;
- `schema` is the value shape (number, boolean, record, event type).

An **interface** is a pair of finite lists of port types, `(In, Out)`.

Conservation is a property of the kind: a material flow out of one port equals
the flow into the port it is wired to, over any interval, less what an explicit
loss node removes. Information is copied and may fan out; material may not fan
out without an explicit splitter that conserves the sum. Evaluation flows only
from an eval node to the thing it judges, or from it to a decision.

**Rule P1 (typing).** A wire from output `o` to input `i` is legal only if
`kind(o) = kind(i)`, `unit(o) = unit(i)` and `schema(o)` is accepted by
`schema(i)`.
Module: `src/domain/systemgraph/ports.ts` (S2). Test:
`tests/unit/systemgraph-ports.test.ts`, property "every composed diagram
contains only legal wires".

**Rule P2 (material fan-out).** A material output feeds at most one input.
Same module and test.

**Rule P3 (drains).** A material input may be marked a **drain**: the rate it
is fed at is material leaving the system, as an S1 outflow port is (the
adapter marks outflow ports this way). A drain is fed only from outside the
diagram, by an outer input that is itself a drain; a box's material output
never feeds another box's drain, and an outer drain never feeds an ordinary
input. Only material inputs may be drains. Without P3 the same material would
count as leaving twice, or as arriving when it leaves, and L6 would fail.
Module: `src/domain/systemgraph/wiring.ts` (`checkDrain`). Tests: a refusal
test in `systemgraph-ports.test.ts`, and the L6 property, which wires drains
both ways and checks that P3 refuses exactly the box-fed ones and the books
balance on every diagram it accepts.

## 2. A system is an open dynamical system

Following Vagner, Spivak and Lerman (dossier §4.1), a **system** with interface
`(In, Out)` is

```
S = (X, x₀, update, readout)
  X        a set of states (a9a7's stocks, plus any internal memory)
  x₀ ∈ X   the initial state
  update:  X × In → X          (discrete time)  or  ẋ = f(x, i)   (continuous)
  readout: X → Out
```

The readout depends on the state only, not on the current input. Such a
system is a **Moore machine**. Pipes requires this of every primitive system
because it is the condition under which feedback wiring is well defined: if an
output could depend on the same instant's input, a wire from that output back
to that input would be an equation to solve rather than a step to take. That
case is the **algebraic loop**, which the dynamics layer already refuses
(ADR 0004, `algebraic_loop`).

Continuous models (system dynamics) are integrated on a time step `dt` (Euler
or RK4, ADR 0004) and are then discrete Moore machines on the grid. Agent
systems are discrete and event driven: one update per observation.

Module: `src/domain/systemgraph/system.ts` (S2); the adapter from a dynamics
model (`src/domain/dynamics`) is `from_dynamics.ts`: its stocks are `X`, its
system node ports are `In` and `Out`, its step is `update`. An `info_out`
port whose value depends on an `info_in` within the same step is refused
(`not_moore`); models with delays and `outflow` ports are refused by name
until the dynamics layer exports a single-step function to share.

## 3. Composition by wiring diagrams

### 3.1 Wiring diagrams

Inner interfaces `(In₁, Out₁), …, (Inₙ, Outₙ)`, outer interface
`(In_Y, Out_Y)`. A **wiring diagram** `Φ` is two maps:

```
φ_in  : each inner input port   → one port of  Out₁ ⊕ … ⊕ Outₙ ⊕ In_Y
φ_out : each outer output port  → one port of  Out₁ ⊕ … ⊕ Outₙ
```

subject to P1 and P2. (`⊕` is "the ports of all of these, side by side".)
Every inner input is fed by exactly one source; an inner output may feed many
inputs if its kind allows (P2); an outer output reads one inner output.

### 3.2 The composite system

Given systems `S_k = (X_k, x₀ₖ, update_k, readout_k)` filling the boxes, the
composite `Φ(S₁, …, Sₙ)` has

```
X       = X₁ × … × Xₙ
x₀      = (x₀₁, …, x₀ₙ)
readout(x)    = the outer outputs read through φ_out from (readout_k(x_k))_k
update(x, y)  = (update_k(x_k, i_k))_k   where each i_k is assembled through
                φ_in from the inner readouts (readout_j(x_j))_j and the outer input y
```

Because every readout depends on state only (section 2), each `i_k` is
determined before any update runs: the composite is again a Moore machine.
This is the statement "a system of systems is itself a system".

Module: `src/domain/systemgraph/wiring.ts`, `compose.ts` (S2).

### 3.3 Laws

Write `Φ ∘ₖ Ψ` for substituting diagram `Ψ` into box `k` of `Φ`. The diagrams
form an operad (Spivak 2013); systems form an algebra on it (Vagner, Spivak
and Lerman 2014). The tests check these as properties on random diagrams and
random systems (finite state machines with random tables, generated by
fast-check, seed 20261208):

| Law | Statement | Test (S2) |
|---|---|---|
| L1 identity | Wiring one box straight through to the outer box gives a system with the same trajectories as the box. | `systemgraph-laws.test.ts` "identity" |
| L2 associativity | `(Φ ∘ₖ Ψ) ∘ⱼ Θ = Φ ∘ₖ (Ψ ∘ⱼ' Θ)` as diagrams, where `j'` is `j` renumbered. | "associativity of substitution" |
| L3 equivariance | Renumbering the inner boxes and permuting the systems to match gives the same composite. | "equivariance" |
| L4 algebra | `Φ ∘ₖ Ψ` filled with systems equals `Φ` filled with `Ψ`'s composite in box `k`, as trajectories for every input sequence. This is "nested equals flattened". | "nested simulation equals flattened simulation" |
| L5 typing | Every composite of legal diagrams is legal (P1, P2, P3 hold after substitution). | "composition preserves typing" |
| L6 conservation | Over one composite step of length `dt`, the material held inside changes by `dt` times (material in minus material out across the outer ports, with outer drains counted as out, plus the net flow from clouds inside any box), up to floating point (`1e-9` relative), on diagrams where every material source feeds exactly one place (a source that feeds nothing is flagged `material_unconsumed`). Held material counts stocks and material in transit inside delays. | "material is conserved through composition" |

**Material ports carry rates.** A value on a material port is a rate per unit
of time (tasks per week, say), never an amount per step; this is the system
dynamics convention, and it keeps units honest, since the port's unit is the
stock's unit over time and the same wiring means the same thing at any step
size. A step of length `dt` moves `dt` times the rate. Every box in one
composite steps with the same `dt`. The L6 property runs random diagrams of
finite state machines with `dt` of 0.25, 0.5 or 1, joined to one or two S1
models through the adapter, each with a third order material delay and its own
clouds, so transit and boundary flow are both exercised.

Trajectory equality is checked for 200 random input sequences of length 50
per generated case.

### 3.4 Shared stocks (undirected composition)

Two systems that draw on one budget or one backlog **share a stock** rather
than send messages. Following Baez et al. (dossier §4.2), an **open stock and
flow model** exposes some stocks as its feet; composing two models identifies
a foot of one with a foot of the other (a pushout), and the combined
differential equations are the sum of each model's flows into the shared stock:

```
d(shared)/dt = Σ_models (inflows into shared − outflows from shared)
```

**Law L7.** Composing models and then deriving equations gives the same
equations as deriving each and adding them on the shared stocks. Test:
`systemgraph-shared-stock.test.ts` (S2), on random stock and flow models
built from the dynamics layer's node kinds.

A shared stock is drawn as a stock on the common parent's boundary, so the
Markov blanket rule (section 5.3) still holds.

## 4. Recursion

### 4.1 Expansion

A **system graph** `G` is a wiring diagram whose boxes are **system nodes**.
Each system node `v` has an interface and **either** a primitive behaviour (a
dynamics model, an agent, a workflow, an external product) **or** an
**expansion** `E(v)`: a system graph whose outer interface equals `v`'s
interface. Expanding `v` replaces it by `E(v)`; flattening a graph expands
every node down to primitives.

By L4, a graph and its flattening behave identically. So a reader can open any
node, at any depth, and what they see is consistent with the level above.

### 4.2 Well-foundedness

The expansion relation must be a finite tree (a forest across the
workspace): no node may contain itself at any depth. Self-similarity is
expressed by **templates**: the same template may be instantiated at many
levels, each instance its own node. A template that instantiates itself must
carry a depth argument that strictly decreases, and stops at zero (an
L-system with a depth bound, dossier §7.6).

How it is built (S3). A node holds exactly one of a primitive `behaviour`, an
`expansion`, a `ref` to another system's published graph, or an `instance` of a
template (with an absolute `depth` or, inside a template's own body, `minus`,
a decrease of at least one). `flattenGraph` names each primitive by its dotted
path of node ids (`tree.b0.j1`), and a box's depth is the number of segments in
that path. A template at depth 0 is its base behaviour; above 0 it is its body
with each self instance one level lower. Instances are built once per template
and depth, so a depth 12 tree costs twelve builds, not thousands. The modules
are `recursion.ts` (types, validation, flatten, expand, the reference graph),
`templates.ts`, `levels.ts` (the level-k view), `version.ts` (content hash)
and `normalize.ts` (a strict reader for content sent by people and agents,
which refuses what it cannot read and names the field). The store is the
service `src/domain/services/system_graph.ts` and the route
`/api/systems/[systemId]/graph`.

Checks (S3), tests `systemgraph-recursion.test.ts` and
`systemgraph-version.test.ts`:

- R1: expansion is acyclic (property: random insertions that would create a
  cycle are refused, and nothing else is).
- R2: `flatten(expand(G, v)) = flatten(G)` for every `v`.
- R3: the **level-k view** (every node at depth ≤ k shown, deeper nodes
  collapsed to their boundary) of a flattened graph partitions its primitives:
  every primitive belongs to exactly one visible node.
- R4: L-system generated graphs of depth up to 12 and 10,000 primitives
  flatten in under one second (performance budget).
- The general flatten agrees with S2 substitution applied by hand, so L4
  carries over to it, and it agrees with S1 in behaviour: a ring of S1 models
  joined through their ports and run through `flattenGraph` gives the same
  trajectory as the S1 Euler run, to a relative 1e-9.
- A version id is `sgv_` and the first 32 hex characters of the SHA-256 of the
  canonical content, so it does not change when keys are reordered.
- Publishing refuses a graph with errors, including a reference that would make
  a system contain itself across systems, and publishing the same content twice
  returns the same version.

### 4.3 The Viable System Model as a typed recursion

Each system node may carry a VSM role: `s1` (operations), `s2`
(coordination), `s3` (control), `s3_audit`, `s4` (outside and future), `s5`
(policy). The VSM lint (S16) reports, per expanded node, which roles are
missing among its children, labelled a heuristic. One rule is enforced, not
linted: a node with role `s5` (in Admetos, Govern) is never inside the
expansion of a node whose behaviour it governs (section 6.6).

## 5. Loops

A **loop** is a closed path in a graph together with a **kind** that says
which graph and which semantics. Every loop has an id, a kind, the nodes and
edges on it, and the evals attached to it.

### 5.1 Feedback loops (system dynamics)

A closed path in the causal graph of a dynamics model. Each causal link has a
sign; the loop's **polarity** is the product of the signs: positive is
reinforcing (R), negative is balancing (B). Implemented by ADR 0004
(`findLoops`, `loopPolarity`).

**Loop dominance.** Two measures:

- **Loop score** (Schoenberg, Davidsen and Eberlein, dossier §3.1). For a link
  from `x` to `z`, over one step, with `Δ_x z` the part of `z`'s change
  attributable to `x` (recomputing `z` with only `x` changed):

  ```
  link score   LS(x → z) = |Δ_x z / Δz| · sign(Δ_x z / Δx)
  loop score   LS(ℓ)     = Π over links of ℓ of LS(link)
  relative     RLS(ℓ)    = LS(ℓ) / Σ_m |LS(m)|
  ```

  ADR 0004 implements this (`loopDominance`). This spec adds the
  **dominance phase**: maximal time intervals in which the same loop has the
  largest `|RLS|`.

- **Eigenvalue elasticity** (Kampmann; Kampmann and Oliva, dossier §3.1). At a
  point on the trajectory, linearise: `J = ∂f/∂x`. For each loop with gain `g`
  (the product of the partial derivatives along it) and each eigenvalue `λ`
  of `J`:

  ```
  ε(λ, g) = (∂λ / ∂g) · (g / λ)
  ```

  computed by perturbing `g` and recomputing eigenvalues. Results depend on
  the choice of independent loop set; Pipes uses the shortest independent loop
  set (Oliva 2004) and says so beside the result.

Modules: `src/domain/dynamics` (loop score, S1);
`src/domain/stability/elasticity.ts` (S8). Tests: `stability-elasticity.test.ts`
checks, on a two-stock linear model whose eigenvalues are known in closed
form, that the computed elasticities match the analytic derivatives to `1e-6`.

### 5.2 Agent loops

An agent loop is a discrete system

```
state   c_t        (context: messages, memory, observations so far)
policy  a_t = π(c_t)               (the model's next action)
env     o_t = env(a_t)             (the tool's result)
update  c_{t+1} = h(c_t, a_t, o_t) (append, compact, write memory)
stop    when done(c_t) or t = N    (N is the required step budget)
```

with three levels (dossier §1.2):

- **L1 minimal**: `h` only appends; `env` is a set of tools.
- **L2 operations in the loop**: `h` includes memory reads and writes,
  validation, retries and guardrails, each a node of its own inside the loop.
- **L3 harness**: the loop is a subsystem of a harness system whose other
  subsystems run outside the loop: compaction, offloading, tool discovery,
  idempotency, caching. The harness is an expansion (section 4) whose children
  are the loop and its operations.

Named patterns are constraints on the sequence of observation types in a
trace: **ReAct** alternates reasoning and tool observations; **plan and
execute** begins with one plan step then executes; **Reflexion** writes a
reflection to memory at the end of an episode that later episodes read;
**self-refine** cycles generate, feedback, refine inside one episode.

Termination is a requirement, not a hope: **A1**: every agent loop declares
`N`; the run engine refuses step `N + 1` (already a rail, ADR 0001). Test
`loops-kinds.test.ts` (S7): random policies never exceed `N` steps. A1 holds
whatever the loop's source: LaunchDarkly's agent graphs, for one, impose no
termination rule and leave it to the application (dossier §1.4).

`done` may add the other layered stops of dossier §1.1, each an optional typed
guard with its own stop reason: a **cost budget** (stop when spent cost reaches
`B`), **no progress** (stop after `k` successive iterations whose observations
add nothing new to `c_t`), a **goal check** (an evaluator node that must pass
before `done` may return true), and an **approval gate** on any tool whose
Admetos effect is destructive or external (Admetos ADR 0025, 0026). The stop
reason is recorded on the loop's observation, so the distribution of stop
reasons is read from traces.

The level is **observed**, not declared: an agent's traces are classified by
which observation types (ADR 0006: Langfuse's ten) appear inside and outside
its loop span. Only `generation` and `tool` inside the loop is L1; `retriever`,
`guardrail` or `evaluator` inside it is L2; observations of the harness outside
the loop span (compaction, caching, tool discovery, recorded as `span` or
`chain` under the harness's `agent` observation) is L3.

### 5.3 Learning loops

Three nested controllers at three time scales (Argyris and Schön; dossier
§11.1):

```
single loop    u_t      ← adjust action to close  e_t = goal − y_t
double loop    (goal, model) ← adjust from the history of e
triple loop    the rule by which double-loop changes are made ← adjust
```

**Time scale separation (rule T1).** Each loop must run slower than the one
inside it, by a margin: the interval between double-loop changes must exceed
the time the single loop needs to settle (and its evals to be read) after a
change. Formally, with `τ_settle` the inner loop's settling time and `h` the
outer loop's evaluation horizon, the outer decision interval satisfies
`T_outer ≥ τ_settle + h`. This is the discrete analogue of the singular
perturbation condition for nested adaptive loops (section 12.2), and rule D2
in section 6.6 applies it to improvement. Test `loops-kinds.test.ts`: a configuration that violates T1 is
refused.

**Rule T2 (outside governance).** The loop at each level is adjusted only by
the loop above it. No loop may change its own update rule.

OODA and PDCA are single-cycle phase machines (four phases each, in order);
they are typed loop kinds whose trace check is the phase order.

### 5.4 Evolutionary loops

A population of variants `v₁ … v_m` with traffic shares `x_i` (summing to 1)
and estimated fitness `f̂_i` from evals. Two allowed allocation rules:

- **Replicator step** (dossier §7.2), discrete:
  `x_i ← x_i · (1 + η (f̂_i − f̄))` with `f̄ = Σ x_j f̂_j`. The shares still sum
  to 1 because `Σ x_i (f̂_i − f̄) = 0`, and they stay positive when
  `η < 1 / (f̄ − min_i f̂_i)`. The new mean fitness is `f̄ + η Var_x(f̂)`, so it
  never falls while fitness is constant.
- **Thompson sampling** (dossier §11.4): each request goes to the variant whose
  draw from its posterior is highest.

Variation is the proposal step of section 6. An archive keeps every variant
and its eval history (as AlphaEvolve and the Darwin Gödel Machine do).

**E1:** shares stay on the simplex (non-negative, sum to 1 within `1e-12`).
**E2:** with constant fitness, the replicator step's mean fitness is
non-decreasing. Tests: `loops-evolution.test.ts` (S7), fast-check seed
20261208.

Allocation among live variants is not promotion: a variant only becomes the
version of record through section 6.

### 5.5 Control loops

Balancing loops that close a gap may be declared as **PID** controllers,
`u = K_p e + K_i Σ e Δt + K_d (e_t − e_{t−1}) / Δt`, with anti-windup (the
integral is clamped). Template in `src/domain/dynamics` archetypes (S7).

## 6. Evals and recursive improvement

### 6.1 An eval is a node

An **eval** is a system node with one evaluation output, wired by evaluation
flows to what it judges. Its definition is the tuple

```
eval = (target, unit_of_analysis, metric, data, estimator, uncertainty, decision_rule, version)
```

- `target`: a loop, a system, or another eval.
- `unit_of_analysis`: what one observation is (a run, an iteration, a day, a
  case in a dataset).
- `metric m`: a function from one unit's trace to a number or a label, for
  example success (0 or 1), cost in micro-dollars, minutes to completion, a
  judge's score, a forecast's Brier score.
- `data`: which units: a **dev** set (visible to proposers), a **held-out**
  set (used for promotion decisions), a **protected** set (section 6.5), a
  **canary** slice of live traffic, or all **live** traffic (how a loop
  measure reads, see 6.2).
- `estimator θ̂`: how units become one number (a mean, a proportion, a
  quantile, a paired difference).
- `uncertainty`: an interval or a confidence sequence (6.3).
- `decision_rule δ`: what the eval's output decides, and at what error rate.

An eval is versioned by the hash of its definition, as loop versions are
(docs/loops.md). A verdict always names the eval version.

### 6.2 Loop evals and system evals

- A **loop eval** has a loop as target and the iteration as unit (a loop's
  existing measures read as loop evals as they are, with no migration:
  `loopMeasureEvals` in `src/domain/evals/definition.ts`): does each
  turn of the loop move toward its goal, at what cost. Core metrics: success
  per iteration; the gap `e_t` and its trend (a balancing loop should shrink
  it); iterations to settle; oscillation (sign changes of `Δe`); and, for agent
  loops, stop reasons.
- A **system eval** has a system as target and reads **only its outer
  ports**: what it took in, what it delivered, at what cost, how late.

**Law V1 (boundary invariance).** If two versions of a system produce the same
trace at their outer ports, every system eval gives them the same score. This
is what makes refactoring the inside of a system safe to evaluate, and it is
why evals compose with recursion. Test: `evals-laws.test.ts` (S6): rewire the
inside of random systems without changing their port traces (by L4) and check
the scores are identical.

### 6.3 Estimators and uncertainty

Implemented in `src/domain/evals/estimators.ts` (S6). Each with its test in
`evals-estimators.test.ts`:

- **Proportion** (success rate) with the Wilson interval:
  `(p̂ + z²/2n ± z √(p̂(1−p̂)/n + z²/4n²)) / (1 + z²/n)`. Test: simulated
  coverage (10,000 samples per case) matches the exact binomial coverage, and
  for `n ≥ 30` the exact coverage averaged over `p` from 0.05 to 0.95 is
  within 1.5 points of nominal. It is not within 1.5 points at every `p`:
  Wilson's coverage oscillates with `p` (Brown, Cai and DasGupta 2001) and
  dips to about 93% at `n = 30`, `p = 0.3`, so the test bounds the worst case
  at 2.5 points instead.
- **Paired difference** between two versions on the same units: mean of
  `dᵢ = m(v′, i) − m(v, i)` with standard error `s_d / √n`; with **clustered**
  errors when units share a cluster (the same customer, the same document),
  following Miller (2024): `SE² = (1/n²) Σ_c (Σ_{i∈c} (dᵢ − d̄))²`. Test: on
  simulated clustered data the clustered interval covers at nominal rate where
  the naive one does not.
- **Quantiles** (latency, cost) with a distribution-free interval from order
  statistics, and confidence sequences for quantiles (Howard and Ramdas, 2022,
  arXiv:1906.09712) when monitored over time.
- **Bootstrap** intervals for anything else, with the number of resamples and
  the seed recorded.

**Proper scores** for probabilistic outputs (dossier §12.1),
`src/domain/evals/scoring.ts`:

```
Brier   B(p, y) = (p − y)²
log     L(p, y) = −[y ln p + (1 − y) ln(1 − p)]
```

**Law V2 (propriety).** For every true probability `q` and report `p`,
`E_{y∼q}[B(p, y)] ≥ E_{y∼q}[B(q, y)]`, equality only at `p = q`; the same for
`L`. Test `evals-scoring.test.ts`: fast-check over `p, q ∈ (0, 1)`.

**Calibration**: expected calibration error over `K` equal-mass bins,
`ECE = Σ_k (n_k/n) |acc_k − conf_k|`, reported with its bin count (Guo et al.
2017).

### 6.4 Decision rules: sequential tests

Promotions are decided by tests that stay valid however often they are looked
at (dossier §12.5). `src/domain/evals/sequential.ts` (S6).

**Mixture SPRT for a mean difference** (Johari, Pekelis and Walsh 2015), for
paired differences `dᵢ` with variance `σ²` (estimated, with a plug-in
correction) and a normal mixing distribution of scale `τ²` on the effect:

```
Λ_n = √(σ² / (σ² + nτ²)) · exp( n² τ² d̄_n² / (2σ²(σ² + nτ²)) )
always-valid p-value  p_n = min(p_{n−1}, 1/Λ_n)
```

Reject "no improvement" when `p_n ≤ α`. As built, an unknown `σ²` is the
running unbiased variance inflated by `(n + 1)/(n − 1)`, and the test does
not look before 20 units; V3 measures the effect of that plug-in (4.2% ever
rejected at `α = 0.05`, `τ² = 0.04`). Because `Λ_n` is a nonnegative
martingale under the null, `P(ever p_n ≤ α) ≤ α` (Ville's inequality).

**Confidence sequences** (Howard et al. 2021): a sequence of intervals `C_n`
with `P(∀n: θ ∈ C_n) ≥ 1 − α`. Used for the canary (6.6).

**Non-inferiority** for guard metrics: for each guarded metric `g_k` with
tolerance `ε_k`, test `H₀: Δg_k ≤ −ε_k` the same way, one-sided.

**Many experiments.** Across a stream of promotion tests, the share of wrong
promotions is bounded with online false discovery control (LORD, Javanmard and
Montanari 2018), which sets each test's `α_t` from a budget that grows with
past discoveries.

**Laws.**
- V3 (anytime validity): under a true null, simulated with seed 20261208 over
  2,000 runs of 5,000 steps with a check after every step, the rate of ever
  rejecting is at most `α + 0.01`.
- V4 (power): under an effect of 0.2 standard deviations, rejection happens
  within 2,000 steps in at least 80% of runs (a regression guard on the
  implementation, not a theorem).
- V5 (LORD): on simulated streams with 20% true effects, the realised false
  discovery proportion averaged over 500 streams is at most the target plus
  0.02.

### 6.5 The Goodhart guard

One countermeasure per Goodhart variant (Manheim and Garrabrant, dossier
§12.2). `src/domain/improvement/guard.ts` (S9).

| Variant | Countermeasure | Mechanism |
|---|---|---|
| Regressional (selection on noise) | Promote only on held-out data, never on the data the proposal was tuned on. | The proposer can read the dev set only. Held-out reads go through the operator. |
| Extremal (proxy and goal part ways off-distribution) | Bound the size of each change (6.6, D1); check the held-out inputs cover the region the variant changes behaviour in. | Change distance; input coverage report. |
| Causal (moving the proxy does not move the goal) | Guard metrics that measure the outcome itself, not the proxy, with non-inferiority tests. | Guard list per system, set by people. |
| Adversarial (the system games its judge) | The judge is outside the system: no variant can alter an eval, its data or its grader. Model judges are versioned probes (ADR 0030) and are themselves evaluated (6.7). | Write access rules (6.6, D4). |

**The protected set.** A held-out set used only for promotion decisions,
never shown to proposers, never used for development, answered through a
reusable-holdout mechanism (Thresholdout, Dwork et al. 2015): each query
returns the dev estimate unless the held-out estimate differs from it by more
than a noisy threshold, in which case it returns the held-out estimate plus
Laplace noise, and a budget of such overrides is spent. When the budget is
spent, the protected set is replaced with fresh data by a person or a
scheduled refresh outside the loop. Test `improvement-guard.test.ts`:
an adaptive adversary that queries the mechanism 1,000 times to find a "lucky"
variant overfits the raw holdout (estimated gain above true gain by more than
0.05) but not the guarded one (within 0.02), on simulated data with no true
gains.

### 6.6 The recursive improvement operator

For a system `S` at version `v` (any level of the recursion):

```
improve(S, v):
  1  v′  ← propose(S, v, dev)                   proposer: an agent or a person
  2  refuse if  d(v, v′) > δ_max(S)               bounded change (D1)
  3  tag  leverage(v, v′)                         Meadows level of the highest change
  4  screen v′ on dev; stop if clearly worse
  5  run v′ beside v on held-out units, paired;
     stop with  promote-eligible  when the primary sequential test rejects at α_t
            and every guard non-inferiority test rejects at α_t
     stop with  reject            on futility or on any guard's upper bound below −ε_k
  6  request promotion (Govern: approval, or inside a mandate)  (section 7)
  7  canary: route a fraction ρ of live traffic to v′;
     monitor a confidence sequence for the primary and guard metrics;
     roll back automatically when the sequence for any of them lies wholly
     below the incumbent's value
  8  on success, v′ becomes the version of record; v stays in the archive
```

Every step writes an event and an audit row; every promotion is a claim with a
verdict (section 2 of [system-graph-admetos.md](system-graph-admetos.md)).

**Safety and stability conditions.** These are enforced, not advised.

- **D1 bounded rate of change.** A change distance `d(v, v′)` is computed from
  the version diff: added, removed or retyped nodes and wires count 1 each;
  numeric parameter changes count `|Δ|/scale` with the scale declared per
  parameter. `δ_max(S)` is set per system by people. Promotions per system are
  limited to `k` per window. Test: no sequence of operator calls promotes more
  than `k` versions in a window, or a single change larger than `δ_max`.
- **D2 time scale separation.** The interval between promotions of a system is
  at least the eval horizon plus the measured delay of its feedback (rule T1).
  A loop that decides faster than its evidence arrives is the delayed
  balancing loop of the research dossier §8, and oscillates.
- **D3 monotone improvement on the protected set (a Lyapunov-style
  argument).** Let `Q(v)` be the true expected score of version `v` on the
  protected distribution, and `V(v) = Q* − Q(v)` its distance from any upper
  bound `Q*`. Each promotion is accepted only if the protected-set
  non-inferiority test rejects `Q(v′) ≤ Q(v) − ε`. Then, at each promotion,
  except with probability at most `α_t`, `V(v′) ≤ V(v) + ε`; summing, after `n`
  promotions, `V(v_n) ≤ V(v_0) + nε` except on an event of probability at most
  `Σ α_t`, and the primary test makes the expected direction of travel
  downward. With `ε` set to zero for protected metrics, `V` is non-increasing
  with probability at least `1 − Σ α_t`. This is the precise and limited sense
  in which improvement is monotone: it is a statement about the protected
  distribution and the chosen measure, not about the world. Test: in
  simulation with a known `Q`, the realised `Q` path never falls by more than
  `ε` in more than `Σ α_t` of runs.
- **D4 governance outside the loop.** The operator at level `n` may write the
  versions of `S`. It may not write: the eval definitions that judge `S`,
  their data (dev, held-out, protected), the guard list, `δ_max`, `k`, the
  rollout fraction, the operator's own code, or any Govern policy. These are
  owned by level `n + 1`, and the top level is people. Formally the writable
  set `W_n` of the level-n operator and the parameter set `P_{n+1}` that
  defines it are disjoint, `W_n ∩ P_{n+1} = ∅`, for every `n`. Enforcement
  is by permission (`systems.edit` for variants; `evals.manage`,
  `improvement.manage` for the rest, people only), by Govern policy on the MCP
  tools, and by a test that every operator code path that writes checks the
  target against `W_n`. STOP (dossier §11.3) is the reason this is not left
  to good behaviour.
- **D5 rollback is always safe and always allowed.** Rolling back to the
  previous version of record restores its exact content hash and needs no
  approval, because it returns to something already approved. Test: rollback
  after any sequence of promotions yields a version whose hash equals an
  earlier approved one.
- **D6 stability of the promoted model.** When `S` has a dynamics model, its
  linearisation at the operating point must keep every eigenvalue's real part
  below zero (8.1) and every balancing loop with a measured delay must satisfy
  the delay condition (8.2), or the promotion is refused with the reason.

## 7. Stability and coupling

`src/domain/stability/` (S8).

### 7.1 Equilibria and eigenvalues

For a dynamics model `ẋ = f(x)`, the Jacobian `J = ∂f/∂x` at an equilibrium
`x*` is computed by central differences with step `h = 10⁻⁶ max(1, |x*|)`.
The equilibrium is locally asymptotically stable if every eigenvalue of `J`
has negative real part; for a discrete model, modulus below 1. Eigenvalues
come from a QR iteration (Hessenberg reduction then shifted QR). Tests: on
matrices with known spectra (diagonal, companion matrices of chosen
polynomials, rotation-scaled blocks), eigenvalues match to `1e-9`; for random
symmetric matrices, the sum of eigenvalues equals the trace and the product
equals the determinant to `1e-8` relative.

### 7.2 Delay margin

For a balancing loop with gain `K` and pure delay `τ`, approximated as
`ẋ(t) = −K x(t − τ)`: stable exactly when `0 < Kτ < π/2`. Pipes estimates `K`
from the loop's link gains and `τ` from the delay recorded on its edges
(material or information delays in ADR 0004, or measured lags from traces),
and flags `Kτ > 1.2` as "close to oscillation" and `Kτ ≥ π/2` as "will
oscillate". Test `stability-delay.test.ts`: simulated trajectories decay for
`Kτ ∈ {0.5, 1.0, 1.4}` and grow for `Kτ ∈ {1.65, 2.0}` (checked during
the writing of this spec with a direct simulation; the boundary is
`π/2 ≈ 1.571`).

### 7.3 Coupling: Laplacian and synchronisation

For the undirected graph of systems that exchange flows, with adjacency `A`
(weights: flow volume) and degree matrix `D`, the Laplacian is `L = D − A`.

- Rows of `L` sum to zero, so `λ₁ = 0`; `λ₂ > 0` exactly when the graph is
  connected. `λ₂` is reported as coupling strength.
- For periodic loops (cadences), the phase of loop `j` at time `t` is
  `θ_j(t) = 2π (t − t_j^last) / (t_j^next − t_j^last)` from its run start
  times. The order parameter `r(t) = |(1/N) Σ_j e^{iθ_j(t)}|` is 0 for
  scattered phases and 1 for lock-step. A sustained `r > 0.8` over loops that
  share a downstream resource is flagged.

Tests `stability-spectral.test.ts`: Laplacian rows sum to zero; `λ₂ = 0` for
disconnected random graphs and `> 0` for connected ones; `r = 1` for equal
phases and `r ≈ 0` (below `3/√N`) for uniform random phases.

### 7.4 Koopman modes (exploratory)

From snapshots `x_0 … x_T` of chosen observables, dynamic mode decomposition
fits `A` minimising `Σ ‖x_{t+1} − A x_t‖²` via a truncated SVD; the
eigenvalues of `A` give modes. Labelled exploratory in the interface. Test:
noiseless data from a known linear system recovers its eigenvalues to `1e-8`.

## 8. Scaling and growth diagnostics

`src/domain/scaling/` (S12). All results are labelled descriptive.

### 8.1 Allometric exponents

To fit `Y = Y₀ N^β` across a system's own history or across sibling systems:
fit `ln Y = ln Y₀ + β ln N + noise` by maximum likelihood with a stated noise
model (log-normal by default, with the variance allowed to depend on `N` as in
Leitão et al. 2016). Report `β̂`, its interval, and the likelihood ratio of
`β ≠ 1` against `β = 1`. The verdict is one of "sublinear", "linear",
"superlinear", or "cannot tell", the last whenever the interval contains 1.
Test: synthetic data with `β ∈ {0.8, 1.0, 1.15}` and `n = 200` recover `β`
within the reported interval in at least 94% of 1,000 seeded runs.

### 8.2 Power-law tails (Clauset, Shalizi and Newman)

For a positive sample above a cutoff `x_min` (continuous case):

```
α̂ = 1 + n [ Σ_{i: x_i ≥ x_min} ln(x_i / x_min) ]⁻¹
```

`x_min` minimises the Kolmogorov-Smirnov distance between the data above it
and the fitted law. Goodness of fit: 1,000 synthetic samples from the fit;
`p` is the share with a larger KS distance; `p < 0.1` rules the power law out.
Comparison with lognormal, exponential and stretched exponential by the Vuong
likelihood ratio test. Verdicts: "not a power law", "consistent with a power
law, and also with <alternative>", "consistent with a power law, favoured over
the alternatives". Fewer than 50 points above `x_min` gives "too little data".
Tests: synthetic Pareto data recovers `α` within 0.1 for `n = 5,000`;
lognormal data with `σ = 2` is not reported as "favoured" in more than 10% of
seeded runs.

### 8.3 Growth curves

Fitted to cumulative counts (adopters, runs, records) by least squares on the
level with intervals by bootstrap; chosen by AIC with the rule that a
difference under 2 is "no preference".

```
logistic   N(t) = K / (1 + ((K − N₀)/N₀) e^{−rt})
Gompertz   N(t) = K exp( ln(N₀/K) e^{−rt} )
Richards   dN/dt = (r/ν) N (1 − (N/K)^ν)        (ν = 1 logistic, ν → 0 Gompertz)
Bass       F(t) = (1 − e^{−(p+q)t}) / (1 + (q/p) e^{−(p+q)t})
```

Tests: each model's closed form solves its differential equation (numerical
derivative within `1e-6`); Richards with `ν = 1` equals logistic exactly;
fits to noiseless curves recover parameters to `1e-4`.

### 8.4 Faster than exponential (exploratory)

`dN/dt = a N^β` with `β > 1` solves to
`N(t) = [N₀^{1−β} − (β − 1) a t]^{−1/(β−1)}`, which diverges at
`t_c = N₀^{1−β} / ((β − 1) a)`. Pipes fits `β` and reports only whether
`β > 1` is favoured over the exponential (`β = 1`) by likelihood ratio, as
"growing faster than exponential", never `t_c` as a date. Test: closed form
against numerical integration.

### 8.5 Robustness by percolation

Remove nodes of the org graph uniformly at random (failure) or by degree
(attack) in steps of 5%, and report the size of the largest connected
component. Test: on a ring, removing any one node leaves `n − 1` connected; on
a star, removing the hub leaves components of size 1.

## 9. Causal discovery from traces

`src/domain/discovery/` (S11).

### 9.1 From traces to series

Observations are binned per node at a fixed interval `Δ` (chosen to be at
most half the shortest delay of interest) into series: counts, error rates,
mean latency, queue length (by Little's law where a queue is not observed
directly). Series are detrended (first differences, or removal of a fitted
weekly pattern) and checked for stationarity (augmented Dickey-Fuller); a
non-stationary pair is not tested.

### 9.2 Tests

- **Granger** (linear): for lag order `p` chosen by BIC, compare
  `Y_t ~ Y_{t−1..t−p}` with `Y_t ~ Y_{t−1..t−p} + X_{t−1..t−p}` by the F test.
- **Transfer entropy** (Schreiber):
  `T_{X→Y} = Σ p(y_{t+1}, y_t^{(k)}, x_t^{(l)}) ln [ p(y_{t+1} | y_t^{(k)}, x_t^{(l)}) / p(y_{t+1} | y_t^{(k)}) ]`,
  estimated by the Gaussian formula `T = ½ ln(σ²_restricted / σ²_full)` by
  default (equal to the Granger statistic up to a factor, Barnett et al. 2009)
  and by a k-nearest-neighbour estimator when asked; significance by
  permutation of the source series in blocks.
- **Convergent cross mapping** for pairs flagged as nonlinear and
  deterministic: embed with dimension `E` and lag `τ` chosen by simplex
  prediction; cross-map skill `ρ(L)` must rise with library length `L` and
  converge.

### 9.3 Multiple testing and suggestions

All pairs and lags are tested together; Benjamini-Hochberg controls the false
discovery rate at `q = 0.05`. A surviving pair becomes a **suggested edge**:
source node, target node, lag, method, statistic, `q`-value, the window of data
and the caveats that apply (shared calendar, a common upstream). Suggested
edges are never drawn as edges until a person accepts one. Pairs already
linked by trace nesting or by bus lineage (ADR 0024 `causationid`) are not
suggested: those edges are observed.

Tests `discovery.test.ts`: on simulated vector autoregressions with a known
sparse structure (seed 20261208), the share of false edges among suggestions
is at most 0.05 + 0.02 averaged over 200 simulations, and at least 80% of true
edges with coefficient above 0.3 are found at `n = 2,000`; transfer entropy is
never negative; the Gaussian transfer entropy equals half the log ratio of
residual variances to `1e-9`.

## 10. Operations from traces

`src/domain/observability/operations.ts` (S5), test
`tests/unit/observability-operations.test.ts`. Read per node of the observed
graph: each observation is an item that arrives at its start and leaves at its
end, at the node it is keyed to; trace roots stand for whole executions and
are left out. The system's arrivals are traces whose root starts in the
window, so a node's visit ratio is its visits per trace. One server per node.
The service returns these with every observed graph, over the window asked
for or, without one, the span of what was observed.

Past the retention window the same figures are kept as daily sums
(`src/domain/observability/rollup.ts`, ADR 0006): per node and UTC day,
`n`, `Σd`, `Σd²` of durations and `Σg`, `Σg²` of interarrival gaps within the
day, all exact. Summed over days they give the service time, `ρ = Σd/T` over
the days' span, both coefficients of variation and Kingman's wait; a view
over raw rows equals the view over rollups plus the raw remainder.

- **Little's law.** For a window `[0, T]` and items with arrival `a_i` and
  departure `d_i`: `L = (1/T) ∫₀ᵀ N(t) dt`, `λ = n/T`, `W = (1/n) Σ (d_i − a_i)`.
  When every item arrives and leaves inside the window, `L = λW` exactly,
  because `∫ N(t) dt = Σ (d_i − a_i)`. With items crossing the window edges,
  the discrepancy is bounded by the time those items spend inside it.
  As built: `L` is the exact integral over the window divided by `T`; `λ`
  counts arrivals inside the window; `W` averages those arrivals' time in the
  system, counted up to the window's end for an item still present then. Then
  `T(L − λW)` is exactly the time spent inside the window by items already
  present at its start, so `0 ≤ L − λW ≤ bound`, where `bound` is the time all
  edge-crossing items spend inside the window over `T` (`littleHolds` checks a
  separately measured `L` against that interval). Test:
  fast-check over random arrival and departure sets: exact equality (to
  `1e-9`) for closed windows; the discrepancy within its bound otherwise. A
  live check that fails beyond the bound flags the node's data or its
  stationarity.
- **Utilisation and bottleneck.** For a resource `j` with visit ratio `v_j`
  and mean service time `s_j` at arrival rate `λ`: `ρ_j = λ v_j s_j`; the
  throughput bound is `λ < min_j 1/(v_j s_j)`; the bottleneck is
  `argmax_j ρ_j`.
- **Waiting time.** Kingman's approximation for a single server:
  `W_q ≈ (ρ/(1 − ρ)) · ((c_a² + c_s²)/2) · s`, where `c_a` and `c_s` are the
  coefficients of variation of inter-arrival and service times. Labelled an
  approximation; exact for M/M/1 (`c_a = c_s = 1`), which the test checks
  against `W_q = ρ s/(1 − ρ)`.

## 11. Variety (heuristic)

`src/domain/systemgraph/variety.ts` (S16). With disturbance classes `D` and
response classes `R` assigned to observations, and outcome classes `E`:
entropies by the plug-in estimator with the Miller-Madow correction
`Ĥ = Ĥ_plugin + (m − 1)/(2n)` (`m` observed classes). The report compares
`Ĥ(E)` with `Ĥ(D) − Ĥ(R)` and says whether the system's responses are as
varied as what it meets. Labelled a heuristic, with the class definitions shown.
Test: on constructed tables where outcomes are a function of disturbance and
response, `H(E) ≥ H(D) − H(R)` holds exactly for the true distributions.

## 12. Plan levels: strategic, tactical, operational

Three kinds of plan sit at three depths of the recursion. This section maps
them, argues the mapping, and states the rules that keep the levels stable.
Each statement is marked **[established]** (a published result or a
long-standing, widely used framework) or **[design]** (a choice Pipes makes,
argued from the literature but not proved by it). Sources: dossier §13.

### 12.1 The three levels and where they sit

Anthony (1965) separated **strategic planning** (deciding objectives and the
resources and policies that govern them), **management control** (making sure
resources are obtained and used to meet those objectives) and **operational
control** (making sure specific tasks are carried out) **[established]**, as a
taxonomy that management accounting and operations research have used since;
the common names are strategic, tactical and operational. Hierarchical
production planning (Hax and Meal 1975) built the same three tiers into
optimisation, each tier constraining the next **[established]**. Beer's VSM
distinguishes the "inside and now" (System 3, with System 1 doing the work)
from the "outside and then" (System 4), with System 5 holding identity and
balancing the two **[established]**, as a model.

Pipes puts plan level on the VSM role of the node that owns the plan
**[design]**:

| Plan level | VSM functions | Owns | Horizon `H` | Review cadence `R` | Typical loop speed |
|---|---|---|---|---|---|
| Strategic | System 5 (identity, policy) and System 4 (outside and future) | Objectives, what the system is for, which systems exist | quarters to years | monthly to quarterly | slowest |
| Tactical | System 3 (with 3\* audit and 2 coordination) | Targets per subsystem, allocation of people, agents, budget and time | weeks to a quarter | weekly to per sprint | medium |
| Operational | System 1 | The work itself: tasks, runs, loop iterations | hours to days | per run or daily | fastest |

The argument for the mapping: Anthony's strategic planning sets objectives
and policies, which is System 5's job, and does so from a view of the
environment and the future, which is System 4's; Anthony's management control
obtains and allocates resources against those objectives, which is Beer's
definition of System 3's resource bargain with the System 1 units; operational
control carries out specific tasks, which is System 1. The horizons differ
because each level's decisions take that long to show effects.

**Plan level is a property of recursion level, relative, not absolute
[design].** In the VSM every System 1 unit is a viable system with its own
Systems 3 to 5 (section 4.3). So a team's sprint plan is tactical to the team
and operational to the company. The plan level of a node is computed from its
role in its parent's expansion: a node with role `s5` or `s4` plans
strategically for its parent, `s3` tactically, `s1` units operationally. The
same plan record can therefore read as tactical in one view and operational in
another, and the view says which parent it is relative to.

### 12.2 Time scale separation keeps the levels stable

Hierarchical control theory treats a fast subsystem nested in a slow one by
singular perturbation **[established]**. Write the slow state `x` (strategic
and tactical: targets, allocations) and the fast state `z` (operational work)
as

```
ẋ   = f(x, z)          slow
ε ż = g(x, z)          fast, with ε = τ_fast / τ_slow small
```

If, for each fixed `x`, the fast system settles exponentially to a unique
`z = h(x)`, and the reduced slow system `ẋ = f(x, h(x))` is exponentially
stable, then the full system is exponentially stable for every `ε` below some
`ε* > 0` (Tikhonov's theorem; Kokotović, Khalil and O'Reilly 1986; Khalil,
*Nonlinear Systems*, the singular perturbation stability theorem). In words:
if the work below settles quickly for any given target, and the targets would
be stable if the work settled instantly, the whole is stable provided the
levels are far enough apart in speed. Simon (1962) gives the same picture for
near-decomposable hierarchies: interactions inside a subsystem are fast and
strong, between subsystems slow and weak, which is what lets a hierarchy be
analysed level by level **[established]**.

The theorem gives existence of `ε*`, not its value. Pipes therefore enforces a
measurable form of the condition **[design]**, rule T1 of section 5.3 applied
to plans:

```
R_level ≥ τ_settle(level below) + h_eval(level below)          (PC1)
H_level ≥ R_level                                              (PC2)
```

where `τ_settle` is the measured time for the level below to reach its new
operating point after a change of target (from traces), and `h_eval` the
horizon of the eval that reads it. A tactical review every week over
operational work that takes three weeks to show an effect violates PC1 and is
refused with that reason. Pipes also reports the measured ratio
`ε̂ = τ_settle(below) / R_level` per pair of levels and flags `ε̂ > 1/3`
**[design]** as "levels too close in speed"; the threshold is a conservative
engineering choice (no universal value exists) and is a setting.

Test (S18) `plans-levels.test.ts`: on a two-level linear model with a known
stability boundary in `ε`, simulated trajectories converge for configurations
that satisfy PC1 and the `ε̂` threshold, and the model's own eigenvalues
(section 7.1) confirm stability at those settings.

### 12.3 A plan cascades down, and each level evaluates the level below

A **plan** at level `ℓ` is `(objective, metric M_ℓ, target, horizon H_ℓ,
children)`, where the children are plans at level `ℓ − 1` (or work, at the
operational level). Cascading is the act of writing the children
**[established as practice]**: hierarchical planning (Hax and Meal),
management by objectives (Drucker 1954) and its descendants (OKRs) all
decompose an objective into lower targets.

Pipes adds one rule **[design]**: **every cascade step states an expectation,
and the level above grades it.** When a strategic objective becomes tactical
targets, the strategic plan records "if these targets are met, `M_strategic`
moves by at least `δ` by `H`"; when a tactical target becomes operational work,
the tactical plan records "if this work is done, `M_tactical` moves by at
least `δ` by `H`". Each expectation is a claim with a `measure` check
(direction, baseline measured at cascade time, horizon): the same shape as
Operate's calibration and Admetos ADR 0030. Its grade is the **plan eval**:

```
plan eval of level ℓ − 1, judged at level ℓ:
  did the children's outcomes (done, on time) move M_ℓ as expected?
  outcome ∈ {met, missed, refuted, unevaluable}
```

with the estimator and interval of section 6.3. This is "each level is an
eval of the level below", stated precisely. It separates two failures that a
plain progress bar merges: the work was not done (an operational miss) and
the work was done but the metric did not move (a planning miss at the level
above: the cascade's theory was wrong). Only the second is evidence against
the plan. When an agent wrote the cascade, the expectation is published as an
ADR 0030 claim; when a person did, it is stored and graded the same way and
publishes nothing (people are never graded).

Law PL1 (S18): progress rolls up only along cascade links, and a plan's
derived progress equals the rollup of its children (Operate's derived goal
progress, generalised); property over random plan trees. Law PL2: a plan eval
reads only the metric `M_ℓ` and the children's outcomes, so restructuring the
children without changing their outcomes leaves the grade unchanged (law V1 of
section 6.2 at the plan level).

### 12.4 Evals feed back up: escalation is double-loop learning

Single-loop learning adjusts action to meet a fixed target; double-loop
learning changes the target or the theory behind it (Argyris and Schön)
**[established]** as a framework. Across plan levels, a miss at one level
should first be handled at that level (single loop: redo, reassign, retry),
and only a **persistent** miss should reach the level above, which then
reconsiders its targets (double loop) **[design]**. Two triggers, both with
statistical definitions so that noise does not escalate:

- **Operational to tactical.** The tactical plan monitors its operational
  children's miss indicator (`1` if a child missed its due date or its
  outcome check). A one-sided CUSUM (Page 1954) **[established]**,
  `S_t = max(0, S_{t−1} + x_t − k)`, signals when `S_t > h`, with `k` halfway
  between the acceptable and the alarming miss rate and `h` chosen for an
  average run length to false alarm of at least one tactical review period.
  The signal opens a **tactical review**: a Pipes review item and, for
  Operate, a plan question (section 12.5).
- **Tactical to strategic.** A **persistent tactical gap** is a tactical
  metric whose confidence sequence (section 6.4) lies wholly on the wrong
  side of its target for longer than the tactical horizon `H_tactical`. It
  opens a **strategic review**.

Both triggers use a dead band, as Operate's situations do: once open, a review
stays open until a person or the review closes it, and the trigger does not
re-fire for the same plan until its statistic has returned inside the band, so
a level does not flap between "fine" and "under review". Escalation never
changes the plan by itself: it asks the level above (people, or an agent with
the permission at that level) to decide, which keeps governance outside the
loop (rule D4). A review may end in "keep the target", "change the target"
(double loop) or "change the objective" (strategic, double loop at the top),
and the decision is recorded with its reasons.

Tests (S18): on simulated miss sequences, the CUSUM's false alarm rate per
review period is at most the configured rate plus 0.01 over 2,000 seeded runs,
and a step change in miss rate is detected within the configured delay in at
least 90% of runs; the persistent-gap trigger never fires while the confidence
sequence contains the target (property); triggers do not re-fire inside the
dead band (property over random metric paths).

### 12.5 Operate's planning records on the three levels

Operate already holds a workspace's plans. Pipes reads them as plan nodes and
does not copy them; each is linked `about` its Operate record. The mapping
**[design]**, argued from what each record does in Operate:

| Operate record | What it is in Operate | Plan level | Why |
|---|---|---|---|
| Workspace goal (`goals`, workspace scope) | A target with a value and a due date; progress derived from a linked list when set | Strategic, when long horizon and not linked to one list; tactical when linked to a single list | A goal tied to one project's completions is a target for that project (tactical); an unlinked company goal is an objective (strategic). |
| Plan decision (`plans`: question, option, evidence, decision) with a calibration claim | Deliberation whose decision carries an expected effect graded by a cron | Strategic or tactical, by the decision's scope | Choosing what to do and stating what it should achieve is the planning act; calibration is already the plan eval of 12.3. |
| Roadmap and its phases (`roadmaps`) | Workspace-level sequence of phases that projects slot into | Tactical (the bridge from strategic) | Sequencing projects across months is allocation of effort over time, System 3's job. |
| Execution plan (`executionPlans`) | An objective compiled into a roadmap, projects, tasks and assignments, reviewed by a person before agents dispatch | The cascade operator from strategic to tactical to operational | It is literally the decomposition step; its success criteria are the expectations of 12.3. |
| Project (`lists`) with milestones | A body of work with dated checkpoints and derived progress | Tactical target with operational children | A milestone is a tactical checkpoint; its tasks are the work. |
| Sprint (`sprints`) with capacity | A timebox with committed tasks against capacity | Tactical, short end (allocation of capacity for one cycle) | Committing capacity is a resource bargain (System 3); the tasks inside are operational. |
| Task (`tasks`), subtasks, checklist, claims, outcome checks | A unit of work, its acceptance criteria, its soft lock, its later check | Operational | The work itself; outcome checks are operational evals. |
| Pipes run, loop iteration | One execution of a procedure | Operational | Same. |
| Govern policies, Company OS identity documents | What agents may do; what the company is | Strategic (System 5) | Identity and policy. |

Consistency rules between Pipes and Operate **[design]**:

1. Operate stays the record of plans; Pipes holds the graph view, the level
   assignment, the cascade expectations it graded, and the escalation triggers.
   Neither writes the other's records; Pipes links `about`.
2. A plan's level is derived from its place in the cascade (12.1), not stored
   twice: if a goal becomes linked to a list in Operate, Pipes re-derives it as
   tactical on the next event.
3. Progress is never re-computed differently: Pipes uses Operate's derived
   progress (goal rollup, milestone counts) as the operational outcome input,
   and its own estimator only for the metric `M_ℓ`.
4. Escalations become Operate plan questions (deliberation is a place in
   Operate), linked `from` the Pipes review, so people answer where they
   already decide.
5. Calibration claims from Operate decisions and Pipes plan evals are one
   series per plan: a plan eval is not created when an Operate calibration
   claim already covers the same metric and horizon.

Test (S18) with Operate fixtures: every Operate record type above maps to
exactly one level given its links; re-linking a goal changes its level and
nothing else; progress read from Operate fixtures equals Operate's derived
value.

## 13. What the engine guarantees, in one list

1. Composition is closed, associative, unital and equivariant, and nesting
   behaves like flattening (L1 to L5).
2. Material is conserved through composition (L6), including shared stocks
   (L7).
3. Recursion is unbounded in depth and well founded (R1 to R3).
4. Every agent loop stops (A1); learning loops are slower than the loops they
   adjust (T1) and governed from outside (T2).
5. System evals depend only on boundary behaviour (V1); probabilistic grades
   use proper scores (V2); decisions are anytime-valid (V3) and false
   promotions are controlled across experiments (V5).
6. Improvement is bounded in rate (D1, D2), monotone on the protected set
   with stated probability (D3), never touches its own governance (D4), and can
   always be undone (D5).
7. Every scaling, power-law and growth result is reported with its interval
   and a verdict that can say "cannot tell".
8. Discovered edges are suggestions with controlled false discovery, never
   facts.
9. Plans sit on three levels tied to the recursion, reviewed at cadences that
   respect time scale separation (PC1, PC2); every cascade states an expectation
   the level above grades (PL1, PL2); only persistent misses escalate, and
   escalation asks the level above rather than changing anything itself.
