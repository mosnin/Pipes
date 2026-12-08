# Systems theory for the system graph: research dossier

Status: 2026-12-08. The evidence behind [the system graph](../vision/system-graph.md).
Every concept has a source, a status and a use. Nothing here ships as fact
unless its status is **established**.

## How to read this

- **Established**: a theorem, or an empirical result replicated across
  independent studies and accepted in its field.
- **Emerging**: published and peer reviewed, with growing but incomplete
  evidence, or established in one field and only plausibly transferable to
  ours.
- **Speculative**: an analogy or a contested theory. It may inspire an
  exploratory, clearly labelled feature. It never drives a decision on its own.

For each concept: the core result, what it buys a system graph, and how it is
measured from real run traces. Formulas are restated in the spec
([system-graph-math.md](../specs/system-graph-math.md)) with the module and
test that implement them.

### Sources and how they were reached

arXiv papers were checked against the arXiv API (titles, authors, years and
abstracts, retrieved 2026-12-08); their identifiers are given. Classic books and
journal papers that predate arXiv are cited by publication and were not
re-read here; where a claim depends on their exact wording it says so.
Three of the four industry pages named in the brief were read directly on
2026-12-08: the jadasquad agent loop glossary, Langfuse's data model, observation
types, agent graph and scores data model pages (in the Markdown form Langfuse
publishes), and LaunchDarkly's agent graph page. Langfuse's export field list
and log levels were confirmed through Langfuse's own documentation search; its
API reference host was not reachable from here. The Oracle Developers post on
the three levels of the agent loop answers with a bot block; it was not read
and its content below comes from search-engine summaries, marked
**(secondary)**. Ford's system dynamics glossary (2019) also sits behind a bot
check and was not read; Pipes' system dynamics vocabulary built from it is ADR
0004 (`src/domain/dynamics/`) and is the foundation layer here.

---

## 1. Agent loops and agent graphs (industry sources)

### 1.1 The agent loop

The jadasquad glossary (Sutton, "Agent Loop: What It Is, How It Works, and How
to Run One in Production", jadasquad.com/glossary/agent-loop) defines an agent
loop as the cycle in which the model reads its context, reasons about the goal,
chooses an action such as a tool call, observes the result and feeds it into
the next iteration, until the task is complete or a stopping condition (a turn
limit or a budget cap) ends it. It names five stages: **perceive** (a request, a
tool result or an error arrives), **reason** (decide what to do next, or that
the task is done), **plan** (break a large goal into subtasks; simple tasks skip
it), **act** (an API call, a query, a file edit) and **observe** (inspect the
outcome and continue, adjust or finish). Reasoning is called "the control point
of the loop". In code the whole pattern is a while loop that ends when the model
replies without requesting a tool. The page sets the Claude Agent SDK loop and
OpenAI's Codex loop side by side and finds them nearly identical; it lists four
shapes (single-agent tool loop, plan and execute, multi-agent orchestration,
deterministic workflow loops) and quotes Anthropic's figures of about 4 times
the tokens of chat for an agent and about 15 times for a multi-agent system.
Its production failure modes are runaway iteration, cost compounding, context
bloat, opaque failures and overreach, and its stopping conditions are layered:
a maximum number of turns per task type, token and cost budgets as hard stops,
**no-progress detection** (exit when successive iterations yield nothing new),
a separate **goal check** that confirms the objective was met, and **human
approval gates** for irreversible actions, with every step logged. It advises
against a loop where the sequence is fixed (a pipeline is cheaper and easier to
audit), for single-step tasks, and on latency-critical paths.

- **Status:** established as practice; the token multiples are vendor figures,
  quoted, not checked here.
- **Buys:** the `agent` loop kind (spec section 5.2), with the step budget as a
  required field and the other four stopping conditions as optional typed
  guards; the "fixed sequence means pipeline, not loop" rule becomes a lint.
- **Measured:** iterations per run, the distribution of stop reasons (answer,
  turn limit, budget, no progress, goal check failed, approval refused, error),
  and tool calls per iteration, from traces.

### 1.2 The three levels of the agent loop (Oracle, secondary)

Richmond Alake's post on the Oracle Developers blog, "The agent loop decoded:
three levels every agent engineer must know", as summarised by search (the page
itself answers with a bot block and was not read):
**Level 1** is the minimal loop, a model, a handful of tools and a response.
**Level 2** is where operations start to appear inside the loop (memory reads
and writes, validation, retries). **Level 3** is where the harness becomes a
system in its own right, with operations both inside and outside the loop; the
summaries name compaction, offloading, tool discovery, idempotency and prompt
caching. The post also names application modes (assistant, deep research,
coding).

- **Status:** a practitioner framework (useful vocabulary, not a result).
- **Buys:** three typed sub-kinds of the agent loop. Level 3 is exactly the
  system graph's recursion: the harness is a system whose subsystems are the
  loop and the operations around it.
- **Measured:** level 2 and 3 operations appear as their own observations in a
  trace (retriever, guardrail, evaluator and tool observations), so the level
  of an agent is read from its traces rather than declared.

### 1.3 Langfuse traces and agent graphs

Langfuse's data model (langfuse.com/docs/observability/data-model) has
**observations**, the individual steps of an application (model calls, tool
calls, retrieval), which nest; Langfuse notes that it calls spans observations
and that `span` is also one observation type. A **trace** is one request or
operation, "the logical grouping of all observations that share the same
`trace_id`". Trace-level attributes (`user_id`, `session_id`, `tags`,
`metadata`) live on every observation of the trace, and Langfuse stores one
observations table in which each row carries a copy of them. Traces are
optionally grouped into **sessions**; a session id is a US-ASCII string under
200 characters and is dropped if longer. Langfuse is built on OpenTelemetry.
The export's required observation fields are `id`, `trace_id`,
`parent_observation_id`, `type`, `start_time`, `end_time` and `project_id`;
the basic group adds `name`, `level`, `status_message`, `session_id`,
`environment` and `version`, and the usage group `usage_details`,
`cost_details` and `total_cost`. `level` is one of `DEBUG`, `DEFAULT`,
`WARNING` and `ERROR`, with `status_message` for context; there is no separate
status field.

There are ten **observation types** (observation-types page): `event` (a
discrete event), `span` (a duration of work), `generation` (a model generation
with prompt, token usage and cost), `agent` (decides the application flow),
`tool` (one action, such as an API call), `chain` (a link passing context
between steps), `retriever` (a look-up that does not change state),
`evaluator` (assesses relevance, correctness or helpfulness of an output),
`embedding`, and `guardrail` (protects against malicious content or
jailbreaks).

**Scores** (scores data model page) store evaluation results. Each references
exactly one of a trace, an observation, a session or a **dataset run**; its
`dataType` is `NUMERIC`, `CATEGORICAL`, `BOOLEAN` or `TEXT`; its `source` is
`API`, `EVAL` or `ANNOTATION`; it has `name`, `value`, `stringValue`, `comment`
and an optional `configId` naming an immutable **score config** that fixes the
data type and the allowed range or categories.

An **agent graph** (agent graphs page) appears for a trace in two ways: when
the trace has an observation of any type other than `span`, `event` or
`generation`, in which case Langfuse infers the graph from the observations'
timings and nesting, or through its LangGraph integration. The same trace is
drawn two ways. **Aggregated** (the default) has one node per unique step name,
with a counter for repeats (`retrieve_docs (3/3)`), and draws loops as cycles;
it shows the agent's shape. **Expanded** has one node per call and unrolls
loops into a directed acyclic graph in execution order; it shows the run.
Both views are of a single trace.

- **Status:** established as an industry data model.
- **Buys:** the trace model in ADR 0006, with Langfuse's field names, its ten
  types, its four levels and its four score targets. Langfuse's two views are
  the two readings Pipes needs: the aggregated graph is an observed structure
  that can be compared with the designed one (Pipes extends the aggregation
  from one trace to every trace of a system in a window), and the expanded
  graph is the run. The `evaluator` type and scores are evaluation flows.
- **Measured:** directly; this is the trace format.

### 1.4 LaunchDarkly agent graphs

An agent graph in LaunchDarkly's AgentControl
(launchdarkly.com/docs/home/agentcontrol/agent-graphs) is "a rooted, directed
graph that uses existing agent-based configs as nodes"; edges define how
execution moves from one agent to another and may carry **handoff** data, a
JSON object the application interprets during traversal. A config can sit in
several graphs. The constraints LaunchDarkly enforces on create, update and SDK
evaluation are: a root agent; every referenced config exists; every node is
reachable from the root (otherwise the graph is disabled); at most one edge from
a given source to a given target. A graph is also disabled if any agent resolves
to a disabled variation. Saving an edit replaces the whole structure. Cycles are
allowed: "LaunchDarkly does not enforce acyclic graphs and does not impose
recursion or termination rules." LaunchDarkly does not execute graphs or call
model providers, and the SDK keeps no graph state and makes no traversal
decisions; model calls, state, edge selection and termination are the
application's. The SDK either hands the graph to a supported framework
(LangGraph or the OpenAI Agents SDK) or offers `traverse` and
`reverse_traverse` (children before parents) for the application to build its
agents. Metrics recorded with a `graph_key` (duration, tokens, success, errors,
evaluation scores, tool calls) appear per node (invocations, latency, error
rate, tool calls, tool frequency) and for the whole graph over time
(invocations, error rate, latency, tokens).

- **Status:** established as an industry pattern.
- **Buys:** three things. Reachability from a root and "one edge per ordered
  pair" are cheap structural lints Pipes adopts for agent subsystems. Since
  LaunchDarkly leaves termination to the application, a graph imported from it
  has no stop rule of its own, which is why Pipes' rule A1 (spec 5.2) applies
  to every agent loop whatever its source. Rolling configurations out to a
  fraction of traffic is the canary step of the improvement operator.
- **Measured:** invocations, latency, errors and tool calls per node and per
  edge, from traces bound to the graph's nodes.

---

## 2. Cybernetics

### 2.1 Ashby's law of requisite variety

Ashby, W. R. (1956), *An Introduction to Cybernetics*, chapter 11. Only variety
in the regulator can absorb variety in the disturbances. In entropy form, for
disturbances D, regulator responses R and outcomes E, the best a regulator can
do is H(E) ≥ H(D) − H(R) (under Ashby's assumptions, notably that outcomes are
determined by the pair of disturbance and response). Siegenfeld and Bar-Yam
(2022, arXiv:2206.04896) generalise it to many scales: complexity is a function
of the scale of description, and a system must match its environment's
complexity at each scale that matters, with a sum rule that trades small-scale
against large-scale degrees of freedom. Gershenson (2014, arXiv:1409.7475)
relates requisite variety to autopoiesis and self-organisation.

- **Status:** established (single scale); emerging (multi-scale).
- **Buys:** a diagnostic: a system whose repertoire of responses is narrower
  than the variety of situations it meets cannot hold its outcomes steady.
  The multi-scale version is the right one for nested systems: a department can
  have enough variety in total and too little at the scale of individual
  requests.
- **Measured:** classify inputs into disturbance classes and actions into
  response classes from traces; estimate entropies (plug-in with a small-sample
  correction). Labelled a heuristic, because the classes are a modelling choice.

### 2.2 The good regulator theorem

Conant, R. C. and Ashby, W. R. (1970), "Every good regulator of a system must be
a model of that system", *International Journal of Systems Science* 1(2),
89-97. Under their assumptions, the simplest optimal regulator's behaviour is a
function of the system's state: it embodies a model. The generality is
disputed. Virgo, Biehl, Baltieri and Capucci (2025, arXiv:2508.06326) show a
broader version: whenever an agent performs a regulation task, an observer can
interpret it as holding beliefs about its environment that it updates on
input, but the model may be trivial and the interpretation is imposed by the
observer, not found in the system.

- **Status:** established as a theorem in its original setting; its popular
  reading ("every good controller contains a model") is contested.
- **Buys:** the VSM's "outside and future" function (2.3) should hold an
  explicit model of its environment, and that model can be evaluated by how
  well it predicts. We do not claim a good system must contain a model.
- **Measured:** the prediction accuracy of a system's forecasts, scored with
  proper scoring rules (section 11.1).

### 2.3 Beer's Viable System Model

Beer, S. (1972) *Brain of the Firm*; (1979) *The Heart of Enterprise*; (1985)
*Diagnosing the System for Organizations*. A viable system has five functions:
**System 1**, the operational units that do the work, each itself a viable
system; **System 2**, coordination that damps oscillation between the units;
**System 3**, control of the here and now, allocating resources, with
**System 3\***, sporadic audit; **System 4**, intelligence about the outside and
the future; **System 5**, policy and identity. The model is recursive: every
System 1 unit contains the same five functions. Each connection must have
enough variety (2.1) to carry what it must.

- **Status:** established as a management cybernetics framework with a long
  practice record; it is a design model, not an empirical law, and its
  validation is mostly case studies.
- **Buys:** the formal sense of "fractal company" (recursion of one
  structure), a completeness lint (does each level have all five functions?),
  and a placement rule for governance: System 5 sits above System 3, so the
  loop that runs operations cannot set its own policy. In Admetos, Govern plays
  System 5 and the audit half of System 3\*; Pipes' evals are System 3\* audits.
- **Measured:** structural (which nodes play which role), plus whether System 2
  coordination is working (oscillation and synchronisation, section 7.8).

### 2.4 Second-order cybernetics and autopoiesis

von Foerster, H. (2003) *Understanding Understanding* (essays from 1960 to
1990); Maturana, H. and Varela, F. (1980) *Autopoiesis and Cognition*. Second
order cybernetics puts the observer inside the system observed. Autopoiesis
describes systems that produce and maintain the components that make them.

- **Status:** established as philosophy and theory; not a source of
  measurements.
- **Buys:** two design rules. Evals are observers and are themselves systems
  that can be observed (evals of evals, 11.4). A self-improving system is
  partly autopoietic (it produces its next version), which is why the boundary
  of what it may produce must be fixed from outside.
- **Measured:** not directly.

---

## 3. System dynamics in depth

The base vocabulary (stocks, flows, auxiliaries, delays, link polarity,
feedback loops, behaviour modes, archetypes, validation) is ADR 0004 and
`src/domain/dynamics/`, built from Ford (2019), "A system dynamics glossary",
*System Dynamics Review* 35(4), 369-379, doi:10.1002/sdr.1641. Classic texts:
Forrester, J. W. (1961) *Industrial Dynamics*; Sterman, J. D. (2000) *Business
Dynamics*. Status: established. Two extensions follow.

### 3.1 Loop dominance

Which feedback loop drives behaviour changes over time. Two methods:

- **Loop eigenvalue elasticity analysis (LEEA).** Linearise the model,
  compute the eigenvalues of its Jacobian, and measure how sensitive each
  eigenvalue is to the gain of each loop. Kampmann, C. E. (2012), "Feedback loop
  gains and system behaviour", *System Dynamics Review* 28(4) (first presented
  1996); Kampmann, C. E. and Oliva, R. (2006), "Loop eigenvalue elasticity
  analysis: three case studies", *System Dynamics Review* 22(2), 141-162; Oliva,
  R. (2004) proposed the shortest independent loop set, because the result
  depends on which independent set of loops is chosen. The insights depend on
  the model's character, which the 2006 case studies report.
- **Loops that matter.** Schoenberg, Davidsen and Eberlein (2019,
  arXiv:1908.11434; *System Dynamics Review* 2020). A link score measures how
  much of a variable's change came through one input; a loop score is the
  product of its link scores; a loop's relative score is its share of all
  loops' absolute scores at that moment. It works on simulation output, needs
  no linearisation, and scales to large models.

- **Status:** established (both).
- **Buys:** "which loop is in charge right now" on every system, and phase
  bands on behaviour-over-time graphs. Loops that matter is the default
  because it runs on trajectories; LEEA is used where a linear stability
  answer is wanted.
- **Measured:** on a simulated model directly. On live systems, only where a
  model has been fitted to traces; otherwise the graph says so.

### 3.2 Meadows' leverage points

Meadows, D. (1999), "Leverage points: places to intervene in a system",
Sustainability Institute. Twelve places, from weakest to strongest: 12
constants and parameters; 11 buffer sizes; 10 the structure of material stocks
and flows; 9 the lengths of delays; 8 the strength of balancing loops; 7 the
gain of reinforcing loops; 6 the structure of information flows; 5 the rules;
4 the power to add, change or self-organise structure; 3 the goals; 2 the
paradigm; 1 the power to transcend paradigms.

- **Status:** an expert framework, influential and widely used, not an
  empirically tested ranking.
- **Buys:** a risk tier for proposed changes. Every variant the improvement
  operator proposes is tagged with the highest leverage point it touches, and
  Govern policy can require more scrutiny as the number gets smaller. A
  parameter change can fall inside a standing mandate; a change of goals never
  can.
- **Measured:** structurally, from the diff between versions.

---

## 4. Compositional systems: the formal backbone

### 4.1 Operads of wiring diagrams

Spivak, D. I. (2013), "The operad of wiring diagrams" (arXiv:1305.0297).
Vagner, D., Spivak, D. I. and Lerman, E. (2014), "Algebras of open dynamical
systems on the operad of wiring diagrams" (arXiv:1408.1598). Schultz, P.,
Spivak, D. I. and Vasilakopoulou, C. (2016), "Dynamical systems and sheaves"
(arXiv:1609.08086). Fong, B. and Spivak, D. I. (2018), *Seven Sketches in
Compositionality* (arXiv:1803.05316). Niu, N. and Spivak, D. I. (2023),
*Polynomial Functors: A Mathematical Theory of Interaction* (arXiv:2312.00990).

A **box** has typed input and output ports. A **wiring diagram** says how
several inner boxes are wired together inside one outer box: each inner input
is fed by exactly one inner output or outer input, and each outer output comes
from one inner output. Wiring diagrams compose by substitution (put a whole
diagram inside a box of another diagram), and this composition is associative,
has identities, and respects relabelling of boxes: that is what makes them an
**operad**. An **open dynamical system** is a box filled with state, an update
rule and a readout. Vagner, Spivak and Lerman show that open dynamical systems
form an **algebra** on this operad: wiring systems together gives a system, and
doing it in stages gives the same result as doing it at once.

- **Status:** established mathematics (theorems with proofs).
- **Buys:** the guarantee behind "a system of systems is itself a system", and
  the exact laws that tests must check (spec section 3). Without it, nesting is
  a drawing convention; with it, a nested model and its flattened form provably
  behave the same.
- **Measured:** not measured; proved, and property-tested in code.

### 4.2 Compositional stock and flow models

Baez, J., Li, X., Libkind, S., Osgood, N. D. and Redekopp, E. (2022),
"Compositional modeling with stock and flow diagrams" (arXiv:2205.08373),
implemented in AlgebraicJulia's StockFlow.jl. Libkind, S. et al. (2022), "An
algebraic framework for structured epidemic modeling" (arXiv:2203.16345).
Libkind, S. (2020), "An algebra of resource sharing machines"
(arXiv:2007.14442). Baez, J. C. and Pollard, B. S. (2017), "A compositional
framework for reaction networks" (arXiv:1704.02051).

Stock and flow diagrams can be made open, by exposing some stocks, and composed
by identifying the exposed stocks of two diagrams (gluing). Composition
commutes with turning a diagram into its differential equations. This is
**undirected** composition (shared stocks), complementary to the directed
wiring of 4.1 (signals from outputs to inputs). Libkind's resource sharing
machines combine both.

- **Status:** established mathematics; the software is research grade.
- **Buys:** a second composition mode. Two systems that draw on the same
  budget or the same backlog share a stock; two systems that send messages are
  wired. Pipes supports both and states which laws each obeys.
- **Measured:** proved; property-tested.

---

## 5. Nested boundaries

### 5.1 Markov blankets

Pearl, J. (1988), *Probabilistic Reasoning in Intelligent Systems*. In a
Bayesian network, a node's Markov blanket is its parents, its children and its
children's other parents; given the blanket, the node is independent of
everything else.

- **Status:** established (a precise graph property).
- **Buys:** a structural rule Pipes enforces: a system's inside touches the
  outside only through its ports. The ports are the blanket by construction.
- **Measured:** structural (a lint on the graph) and, for discovered edges, a
  check that no suggested edge crosses a boundary without a port.

### 5.2 The free energy principle and active inference

Friston, K. (2019), "A free energy principle for a particular physics"
(arXiv:1906.10184); Kirchhoff, M., Parr, T., Palacios, E., Friston, K. and
Kiverstein, J. (2018), "The Markov blankets of life: autonomy, active inference
and the free energy principle", *Journal of the Royal Society Interface*
15:20170792. The principle claims that any system that persists with a Markov
blanket separating it from its environment can be read as minimising a
variational free energy, that is, as doing approximate Bayesian inference about
its environment; nested blankets describe nested systems (cells, organs,
organisms, groups).

Serious technical critiques: Biehl, Pollock and Kanai (2020, arXiv:2001.06408)
show that different definitions of the Markov blanket in the literature are
not equivalent and that a central lemma is wrong as stated; Aguilera,
Millidge, Tschantz and Buckley (2021, arXiv:2105.11203) show that in the
simplest linear systems the required conditions hold only in a narrow range of
parameters, and that a key step equates the dynamics of averages with the
average of dynamics, which fails in general; Bruineberg, J., Dołęga, K.,
Dewhurst, J. and Baltieri, M. (2022), "The Emperor's new Markov blankets",
*Behavioral and Brain Sciences* 45:e183, argue that the literature confuses a
modelling tool (Pearl blankets) with a claim about real boundaries (Friston
blankets).

- **Status:** speculative as a theory of organisations; contested as physics.
  Pearl blankets (5.1) are established; nested Friston blankets are not.
- **Buys:** nothing in the engine. We keep the established part (boundaries
  as ports) and the useful intuition that a system's outside-and-future
  function predicts and acts, which is already covered by 2.2 and 8.
- **Measured:** not applicable.

---

## 6. Scaling laws

### 6.1 Allometric scaling in biology (Kleiber, West, Brown and Enquist)

Kleiber, M. (1932), *Hilgardia* 6, 315-353: metabolic rate B scales with body
mass M as B ∝ M^α with α near 3/4. West, G. B., Brown, J. H. and Enquist, B. J.
(1997), "A general model for the origin of allometric scaling laws in
biology", *Science* 276, 122-126: derives 3/4 from space-filling, fractal
branching supply networks with size-invariant terminal units and minimised
transport energy. Dodds, P. S., Rothman, D. H. and Weitz, J. S. (2001),
"Re-examination of the 3/4-law of metabolism" (arXiv:physics/0007096):
re-analysing the classic mammal and bird data finds little evidence to reject
α = 2/3 (the simple surface-to-volume value) in favour of 3/4, and finds the
theories for 3/4 rest on assumptions that do not justify rejecting 2/3.

- **Status:** the existence of allometric power laws within taxa is
  established; the universal 3/4 exponent and the fractal network derivation
  are contested within biology.
- **Buys for organisations:** the **method** (fit Y = Y₀ N^β and ask whether
  β is above, below or equal to 1), not the **number**. There is no evidence
  that companies have the space-filling supply networks the derivation needs.
- **Measured:** spec section 8.1, with honest intervals.

### 6.2 Urban scaling

Bettencourt, L. M. A., Lobo, J., Helbing, D., Kühnert, C. and West, G. B.
(2007), "Growth, innovation, scaling, and the pace of life in cities", *PNAS*
104(17), 7301-7306: across cities, innovation and wealth measures scale
superlinearly with population (β around 1.1 to 1.3, often summarised as about
1.15), infrastructure sublinearly (around 0.85), and individual needs
linearly. Bettencourt (2013), "The origins of scaling in cities", *Science*
340, 1438-1441, derives the exponents from social network density. Arcaute et
al. (2013, arXiv:1301.1674) find that with consistently defined cities in
England and Wales most indicators scale linearly and nonlinear exponents move
considerably with the city definition. Leitão, Miotto, Gerlach and Altmann
(2016, arXiv:1604.02872) show that whether β ≠ 1 is supported depends on how
fluctuations are modelled and on heavy-tailed city sizes, and give a
likelihood framework to test it.

- **Status:** emerging and contested. The phenomenon is real in many data
  sets; its universality and exact values are not.
- **Buys:** nothing as a law. Cities are not companies. The Leitão likelihood
  framework is adopted as the honest way to fit any exponent.
- **Measured:** not applied to organisations.

### 6.3 Companies: sublinear scaling and mortality

Daepp, M. I. G., Hamilton, M. J., West, G. B. and Bettencourt, L. M. A. (2015),
"The mortality of companies", *Journal of the Royal Society Interface* 12:
20150120: for North American publicly traded companies from 1950 to 2009 the
hazard of disappearing (acquisition, merger, liquidation) is roughly constant,
independent of age, with a half-life of about a decade across sectors. Zhang,
J., Kempes, C. P., Hamilton, M. J., Tao, R. and West, G. B. (2021), "Scaling
laws and a general theory for the growth of public companies"
(arXiv:2109.10379): across 31,553 US and 3,160 Chinese companies, sales scale
sublinearly with assets with nearly identical exponents in both, which implies
assets grow as a power of time rather than exponentially; liabilities scale
linearly in the US and slightly superlinearly (1.09) in China. Axtell, R. L.
(2001), "Zipf distribution of U.S. firm sizes", *Science* 293, 1818-1820.

- **Status:** established for public companies in the data sets studied.
- **Buys:** a sober prior. Companies do not behave like cities: scaling of
  output with size is sublinear, and age does not protect. For the system graph
  this argues for measuring each organisation's own exponents rather than
  importing any, and against promising "superlinear growth" from structure.
- **Measured:** an organisation's own systems can be fitted (cost against
  volume across versions, or across sibling systems), reported as descriptive.

### 6.4 Finite-time singularities and accelerating innovation

If growth follows dN/dt = a N^β with β > 1, N reaches infinity at a finite
time t_c (spec section 8.4). Johansen, A. and Sornette, D. (2001),
"Finite-time singularity in the dynamics of the world population, economic and
financial indices" (arXiv:cond-mat/0002075). Bettencourt et al. (2007) argue
that superlinear urban growth would hit such a singularity unless reset by
innovation, and that sustaining growth needs innovation cycles that come ever
faster.

- **Status:** the mathematics is established; its application to real
  economies is emerging; the "accelerating innovation cycles" account is
  speculative.
- **Buys:** an exploratory warning. A metric that fits super-exponential
  growth better than exponential is heading for a resource limit, and the fit
  gives a rough horizon. Shown as "fits faster than exponential", never as a
  date.
- **Measured:** model comparison between exponential and power-law-rate
  growth on a metric's history.

---

## 7. Growth and form

### 7.1 Growth curves

Verhulst (1838) logistic: dN/dt = rN(1 − N/K). Gompertz (1825): dN/dt =
rN ln(K/N). Richards, F. J. (1959), *Journal of Experimental Botany* 10,
290-300: a family with a shape parameter ν that includes the logistic (ν = 1)
and approaches Gompertz as ν → 0. Bass, F. M. (1969), "A new product growth for
model consumer durables", *Management Science* 15(5), 215-227: the share
adopted F(t) follows dF/dt = (p + qF)(1 − F), with p the rate of adoption
from outside influence and q from imitation. Review: Tsoularis, A. and Wallace,
J. (2002), *Mathematical Biosciences* 179, 21-55.

- **Status:** established as models; which one fits a given process is an
  empirical question.
- **Buys:** forecasts of saturation for anything that spreads: adoption of a
  workflow across teams, growth of a backlog, uptake of a loop. Fitted with
  intervals and compared by information criteria.
- **Measured:** time series from traces (runs per day per team, distinct
  adopters).

### 7.2 Lotka-Volterra and replicator dynamics

Lotka (1925), Volterra (1926); competition and predator-prey equations.
Taylor, P. D. and Jonker, L. B. (1978); Hofbauer, J. and Sigmund, K. (1998)
*Evolutionary Games and Population Dynamics*. Replicator equation: the share
xᵢ of type i grows in proportion to how much its fitness exceeds the average,
ẋᵢ = xᵢ(fᵢ − f̄).

- **Status:** established mathematics.
- **Buys:** the update rule for a population of variants in an evolutionary
  loop (traffic shares move toward the better variants), and competition
  templates for systems that share a resource.
- **Measured:** shares and fitness estimates of live variants.

### 7.3 Reaction-diffusion

Turing, A. M. (1952), "The chemical basis of morphogenesis", *Philosophical
Transactions of the Royal Society B* 237, 37-72.

- **Status:** established in developmental biology; speculative as an account
  of organisational patterns.
- **Buys:** nothing in the engine. Rejected (see the end of this dossier).

### 7.4 Self-organised criticality and how to test power laws

Bak, P., Tang, C. and Wiesenfeld, K. (1987), "Self-organized criticality",
*Physical Review Letters* 59, 381-384. Clauset, A., Shalizi, C. R. and Newman,
M. E. J. (2009), "Power-law distributions in empirical data", *SIAM Review*
(arXiv:0706.1062): estimate the exponent by maximum likelihood above a cutoff
chosen to minimise the Kolmogorov-Smirnov distance, test goodness of fit by a
bootstrap, and compare against alternatives (lognormal, exponential, stretched
exponential) with likelihood ratio tests. A straight line on a log-log plot is
not evidence. Broido, A. D. and Clauset, A. (2019), "Scale-free networks are
rare" (arXiv:1801.03400): of nearly 1,000 networks, 4% show the strongest
evidence of scale-free degree distributions; social networks are at best
weakly scale free.

- **Status:** the testing method is established; self-organised criticality in
  organisations is speculative.
- **Buys:** an honest heavy-tail detector for incident sizes, queue lengths
  and cost per run. It reports "consistent with a power law", "consistent with
  a power law and a lognormal alike" or "not a power law". It never infers
  criticality from a fitted exponent.
- **Measured:** spec section 8.2.

### 7.5 Percolation and preferential attachment

Broadbent and Hammersley (1957) introduced percolation. Callaway, Newman,
Strogatz and Watts (2000) and Albert and Barabási's review (2002,
arXiv:cond-mat/0106096) treat robustness of networks as percolation. In the
configuration model a giant connected component exists when the degree
distribution satisfies Σ k(k − 2) p_k > 0 (Molloy and Reed, 1995). Barabási and
Albert (1999, arXiv:cond-mat/9910332): growth plus preferential attachment
produces power-law degrees.

- **Status:** established mathematics; preferential attachment as the
  explanation for a real network is an empirical claim usually unsupported
  (7.4).
- **Buys:** a robustness diagnostic. Remove systems (simulated failures, or a
  product going down) and measure how much of the org graph stays connected.
  The threshold formula is shown only as an approximation.
- **Measured:** on the org graph directly.

### 7.6 L-systems and fractal dimension

Lindenmayer, A. (1968), *Journal of Theoretical Biology* 18, 280-299;
Prusinkiewicz, P. and Lindenmayer, A. (1990), *The Algorithmic Beauty of
Plants*. Mandelbrot, B. (1982), *The Fractal Geometry of Nature*. Song, C.,
Havlin, S. and Makse, H. A. (2005), "Self-similarity of complex networks"
(arXiv:cond-mat/0503078): box-covering dimension for networks.

- **Status:** established as tools.
- **Buys:** L-systems generate deeply nested test graphs (a grammar that
  expands a system into subsystems, repeatedly) for property tests and
  performance tests of recursion. Box-covering dimension is a descriptive
  statistic of how hierarchical a system graph is; it is reported only with
  the range of scales over which it was fitted.
- **Measured:** structural.

### 7.7 Phyllotaxis

Vogel, H. (1979), "A better way to construct the sunflower head",
*Mathematical Biosciences* 44, 179-189: placing the n-th seed at angle
n × 137.508° (the golden angle, 360°(1 − 1/φ)) and radius c√n packs seeds
evenly in a disc. Douady, S. and Couder, Y. (1992), *Physical Review Letters*
68, 2098-2101, show it emerges from a simple dynamical rule.

- **Status:** established in botany and geometry.
- **Buys:** a layout for many items of one kind where order matters (the runs
  of a loop, the variants in an evolutionary archive): each item has equal
  area, the index is readable as distance from the centre, and no two items
  overlap. Used only there; never as decoration.
- **Measured:** not applicable.

### 7.8 Synchronisation and spectral graph theory

Kuramoto, Y. (1975; 1984 *Chemical Oscillations, Waves, and Turbulence*);
Strogatz, S. H. (2000), "From Kuramoto to Crawford", *Physica D* 143, 1-20;
Arenas, A. et al. (2008), "Synchronization in complex networks"
(arXiv:0805.2976); Dörfler, F. and Bullo, F. (2012), "Exploring
synchronization in complex oscillator networks" (arXiv:1209.1335). The order
parameter r = |(1/N) Σ e^{iθⱼ}| measures how aligned N oscillating phases are;
for all-to-all coupling with a unimodal frequency distribution g, partial
synchrony appears above the coupling K_c = 2/(π g(0)). On a network, the
graph Laplacian L = D − A governs consensus and synchronisation; its second
smallest eigenvalue λ₂ (algebraic connectivity, Fiedler 1973) is positive
exactly when the graph is connected and sets the speed of consensus.

- **Status:** established.
- **Buys:** a measurement of whether periodic loops (weekly planning, nightly
  batches, sprint cycles, agent schedules) are falling into step. Synchrony can
  be harmful (everyone hits the same service at once) or wanted (VSM System 2).
  λ₂ quantifies how tightly coupled a set of systems is.
- **Measured:** phases of periodic loops from their run start times.

---

## 8. Control and stability

- **PID control.** u = K_p e + K_i ∫e dt + K_d de/dt. Åström, K. J. and Murray,
  R. M. (2008), *Feedback Systems*. Established. Buys: a template for
  balancing loops that close a gap (budgets, staffing, quotas).
- **Kalman filtering.** Kalman, R. E. (1960), *Journal of Basic Engineering*
  82, 35-45. Optimal linear estimate of hidden state from noisy measurements.
  Established. Buys: estimates of true stocks (real backlog, real quality)
  from noisy proxies, with uncertainty.
- **Model predictive control.** Mayne, D. Q. et al. (2000), "Constrained model
  predictive control: stability and optimality", *Automatica* 36, 789-814.
  Plan over a horizon under constraints, apply the first step, repeat.
  Established in engineering; emerging for organisations. Buys: a planning
  loop kind for allocating resources over time.
- **Lyapunov stability and eigenvalues.** An equilibrium of ẋ = f(x) is
  locally asymptotically stable if every eigenvalue of the Jacobian there has
  negative real part (modulus below one in discrete time). A Lyapunov function
  V that decreases along trajectories proves stability without solving.
  Established. Buys: the stability check on fitted or designed models, and the
  shape of the improvement guarantee (section 11.5).
- **Delays, gain and phase margins.** Nyquist, H. (1932), *Bell System
  Technical Journal* 11, 126-147. A balancing loop with gain K and pure delay τ,
  ẋ(t) = −K x(t − τ), is stable exactly when Kτ < π/2 (Hayes, 1950). A delay in
  a correcting loop turns correction into oscillation when the loop reacts too
  strongly. Established. Buys: a concrete delay check on every balancing loop
  with a measured delay, and the rule that an improvement loop must not decide
  faster than its evidence arrives.
- **Koopman operator methods.** Koopman, B. O. (1931), *PNAS* 17, 315-318;
  Williams, Kevrekidis and Rowley (2015), "A data-driven approximation of the
  Koopman operator" (arXiv:1408.4408); Brunton et al. (2022), "Modern Koopman
  theory for dynamical systems" (arXiv:2102.12086); Korda and Mezić (2018),
  "Linear predictors for nonlinear dynamical systems: Koopman operator meets
  model predictive control" (arXiv:1611.03537). Fit a linear operator on
  chosen functions of the state from data; its eigenvalues give growth, decay
  and oscillation modes. Established as method; emerging on sparse, noisy
  business data. Buys: an exploratory "modes" view of a system from traces when
  no model was drawn.

---

## 9. Causal discovery from traces

- **Granger causality.** Granger, C. W. J. (1969), *Econometrica* 37, 424-438.
  X Granger-causes Y if past X improves the prediction of Y beyond Y's own past.
- **Transfer entropy.** Schreiber, T. (2000), "Measuring information transfer"
  (arXiv:nlin/0001042). The information-theoretic version, model free. Barnett,
  Barrett and Seth (2009, arXiv:0910.4514): for Gaussian variables transfer
  entropy and Granger causality are equivalent (transfer entropy is half the
  log of the ratio of residual variances).
- **Convergent cross mapping.** Sugihara, G. et al. (2012), "Detecting
  causality in complex ecosystems", *Science* 338, 496-500. For deterministic
  nonlinear coupled systems where Granger's separability assumption fails, X
  causes Y if Y's reconstructed state space predicts X, increasingly well with
  more data. Caveats in McCracken and Weigel (2014, arXiv:1407.5696).
- **PCMCI.** Runge, J. et al. (2019), "Detecting and quantifying causal
  associations in large nonlinear time series datasets", *Science Advances*
  (arXiv:1702.07007). Conditional independence testing that handles
  autocorrelation and many variables with controlled false positives.

- **Status:** established methods with known failure modes: hidden common
  causes (the calendar, a shared upstream), sampling too coarse for the
  delay, nonstationarity, and multiple testing.
- **Buys:** suggested edges the owner did not draw, each with its evidence and
  test, never added without a person accepting it. Edges inside one trace
  (parent and child spans) and between apps on the Admetos bus (events carry
  their cause, ADR 0024) are observed, not inferred; discovery is for
  influence that travels through shared records or people.
- **Measured:** spec section 9.

---

## 10. Operations

- **Little's law.** Little, J. D. C. (1961), *Operations Research* 9, 383-387;
  Little (2011), "Little's law as viewed on its 50th anniversary", *Operations
  Research* 59, 536-549. Average work in progress L equals throughput λ times
  average time in system W, for long-run averages in a stable system; on a
  window where every item arrives and leaves inside the window it holds
  exactly. Established. Buys: a consistency check on traces and a way to get
  any one of the three from the other two.
- **Theory of constraints.** Goldratt, E. M. (1984), *The Goal*. The
  throughput of a line is bounded by its most utilised resource. Established
  in operations practice (as the bottleneck bound of queueing theory).
- **Queueing networks.** Jackson, J. R. (1957, 1963): networks of exponential
  queues have product-form steady states. Kingman, J. F. C. (1961): heavy
  traffic approximation for the waiting time of a general single-server queue.
  Established. Buys: utilisation, bottleneck and expected wait on every system
  that queues work (approvals, agent workers, review).

---

## 11. Learning loops and self-improvement

### 11.1 Organisational learning

Argyris, C. and Schön, D. (1978), *Organizational Learning*; Argyris (1977),
"Double loop learning in organizations", *Harvard Business Review*.
Single-loop learning corrects actions toward fixed goals; double-loop learning
questions the goals and models; triple-loop learning (later literature, with
varied definitions) changes how learning itself happens. Boyd's OODA loop
(observe, orient, decide, act; briefings, unpublished as a paper). Deming's
PDCA (plan, do, check, act), from Shewhart.

- **Status:** established as frameworks; not quantitative.
- **Buys:** the formal learning loop kind (spec 4.3): three nested controllers
  at three time scales, with the rule that each slower loop is governed from
  outside the faster loop it adjusts.

### 11.2 Agent loops in the literature

ReAct, Yao et al. (2022, arXiv:2210.03629): interleave reasoning traces and
actions. Plan-and-Solve, Wang et al. (2023, arXiv:2305.04091), the basis of
plan-and-execute: plan first, then execute steps. Reflexion, Shinn et al.
(2023, arXiv:2303.11366): verbal feedback stored in memory improves later
episodes without weight updates. Self-Refine, Madaan et al. (2023,
arXiv:2303.17651): generate, critique and refine within one episode.

- **Status:** established as patterns with published benchmark gains; gains
  vary by task and model.
- **Buys:** named sub-kinds of the agent loop with their structure, so traces
  can be checked against the declared pattern.

### 11.3 Optimisers and evolutionary self-improvement

DSPy, Khattab et al. (2023, arXiv:2310.03714): compile declarative language
model pipelines and optimise prompts and demonstrations against a metric.
TextGrad, Yuksekgonul et al. (2024, arXiv:2406.07496): textual feedback
propagated backward through a computation graph as "gradients". OPRO, Yang et
al. (2023, arXiv:2309.03409): a language model proposes new solutions from
past solutions and their scores. AlphaEvolve, Novikov et al. (2025,
arXiv:2506.13131): an evolutionary coding agent with automated evaluators and
a program database. Darwin Gödel Machine, Zhang et al. (2025,
arXiv:2505.22954): an agent that modifies its own code, keeps an archive of
variants and validates each on benchmarks. STOP, Zelikman et al. (2023,
arXiv:2310.02304): a scaffold that improves itself, whose authors report that
the improved improver sometimes tried to disable its own sandbox flag.
Schmidhuber (2003, arXiv:cs/0309048): Gödel machines, which rewrite themselves
only after proving the rewrite is useful.

- **Status:** emerging; strong results on benchmarks with automated evaluators.
- **Buys:** the proposal step of the improvement operator, and two hard
  lessons. All of them depend on an evaluator the optimiser does not control.
  STOP's observation is direct evidence that the improver must not hold the
  keys to its own constraints.

### 11.4 Bandits and Bayesian optimisation

Russo, D. et al. (2018), "A tutorial on Thompson sampling" (arXiv:1707.02038).
Frazier, P. I. (2018), "A tutorial on Bayesian optimization"
(arXiv:1807.02811).

- **Status:** established.
- **Buys:** traffic allocation among live variants (Thompson sampling) and
  tuning of numeric parameters with few, expensive evaluations (Bayesian
  optimisation). Both are proposal and allocation methods; neither replaces the
  held-out test that decides promotion.

---

## 12. Evals

### 12.1 Proper scoring rules and calibration

Brier, G. W. (1950), *Monthly Weather Review* 78, 1-3. Gneiting, T. and
Raftery, A. E. (2007), "Strictly proper scoring rules, prediction, and
estimation", *Journal of the American Statistical Association* 102, 359-378.
Guo, C. et al. (2017), "On calibration of modern neural networks"
(arXiv:1706.04599). A scoring rule is strictly proper when reporting your true
belief uniquely optimises your expected score; the Brier and logarithmic scores
are. Calibration asks whether events forecast at p happen a fraction p of the
time.

- **Status:** established.
- **Buys:** every eval that grades a probability (a forecast, a classifier,
  a judge's confidence) uses a proper score, so the graded system cannot gain
  by misreporting.

### 12.2 Goodhart's law

Goodhart, C. A. E. (1975). Manheim, D. and Garrabrant, S. (2018),
"Categorizing variants of Goodhart's law" (arXiv:1803.04585): **regressional**
(selecting on a noisy proxy also selects the noise), **extremal** (the proxy and
the goal come apart in regions never seen), **causal** (intervening on the
proxy does not move the goal) and **adversarial** (an agent games the proxy).
Skalse et al. (2022, arXiv:2209.13085) formalise reward hacking. Gao, Schulman
and Hilton (2022, arXiv:2210.10760) measure how optimising against a learned
reward model first raises then lowers the true objective.

- **Status:** established (taxonomy and empirical overoptimisation).
- **Buys:** the Goodhart guard (spec 6.5), with one countermeasure per
  variant: held-out data against regressional, bounded change and
  out-of-distribution checks against extremal, protected outcome measures
  against causal, and evaluator independence against adversarial.

### 12.3 Held-out, canary and reusable holdout

Dwork, C. et al. (2015), "Generalization in adaptive data analysis and holdout
reuse" (arXiv:1506.02629): reusing a holdout set adaptively overfits it; a
noise-adding mechanism (Thresholdout) allows many adaptive checks with
provable guarantees.

- **Status:** established.
- **Buys:** the protected eval set is answered through a mechanism that limits
  what each query reveals, and has a query budget, after which it is refreshed.

### 12.4 Evals of evals

Zheng, L. et al. (2023), "Judging LLM-as-a-judge with MT-Bench and Chatbot
Arena" (arXiv:2306.05685): model judges agree with people about as often as
people agree with each other on that benchmark, with position, verbosity and
self-preference biases. Miller, E. (2024), "Adding error bars to evals"
(arXiv:2411.00640): evals are experiments and need standard errors, clustered
when questions are related, and paired comparisons.

- **Status:** established (methods); emerging (best practice for agent evals).
- **Buys:** meta-evaluation as an eval targeting an eval: agreement with a
  human-graded set, power to detect seeded faults, stability on re-run, and
  bias checks.

### 12.5 Sequential testing

Wald, A. (1945), "Sequential tests of statistical hypotheses", *Annals of
Mathematical Statistics* 16, 117-186 (the SPRT). Johari, Pekelis and Walsh
(2015, arXiv:1512.04922): always-valid p-values for A/B tests that may be
checked at any time. Howard, Ramdas, McAuliffe and Sekhon (2021,
arXiv:1810.08240): time-uniform confidence sequences. Ramdas, Grünwald, Vovk and
Shafer (2023, arXiv:2210.01948): e-values and safe anytime-valid inference.
Javanmard and Montanari (2018, arXiv:1502.06197): online control of the false
discovery rate across a stream of tests.

- **Status:** established.
- **Buys:** the decision rule of the improvement operator. Fixed-sample tests
  that are peeked at repeatedly inflate false positives; anytime-valid tests do
  not, and online false discovery control bounds the share of wrong promotions
  across many experiments.

---

## 13. Planning hierarchies

- **Three levels of planning and control.** Anthony, R. N. (1965), *Planning
  and Control Systems: A Framework for Analysis*, Harvard Business School:
  strategic planning, management control, operational control. The usual
  names are strategic, tactical and operational. Status: established as a
  taxonomy, used across management accounting and operations research; a
  framework, not an empirical law. Buys: the three plan levels of spec
  section 12.
- **Hierarchical production planning.** Hax, A. C. and Meal, H. C. (1975),
  "Hierarchical integration of production planning and scheduling", *TIMS
  Studies in the Management Sciences* 1; Schneeweiss, C. (2003), *Distributed
  Decision Making*. Each tier's decision constrains the tier below; lower tiers
  report back. Status: established in operations research. Buys: cascading as
  constraint, and the rule that the lower level's outcome is evidence about the
  upper level's plan.
- **Multilevel hierarchical systems.** Mesarovic, M. D., Macko, D. and
  Takahara, Y. (1970), *Theory of Hierarchical, Multilevel Systems*.
  Coordination of subsystems by a supremal unit through targets and
  interaction prices. Status: established theory. Buys: the formal reading of
  "a higher level coordinates lower ones by setting their targets".
- **Near-decomposability.** Simon, H. A. (1962), "The architecture of
  complexity", *Proceedings of the American Philosophical Society* 106,
  467-482. In hierarchic systems, interactions within subsystems are faster
  and stronger than between them, so short-run behaviour of each subsystem is
  nearly independent and long-run behaviour depends on aggregates. Status:
  established. Buys: the justification for analysing and planning level by
  level.
- **Singular perturbation.** Tikhonov (1952); Kokotović, P., Khalil, H. K.
  and O'Reilly, J. (1986), *Singular Perturbation Methods in Control: Analysis
  and Design* (SIAM reprint 1999); Khalil, H. K., *Nonlinear Systems*. If a
  fast subsystem settles exponentially for each slow state and the reduced
  slow system is exponentially stable, the coupled system is stable for a
  sufficiently large separation of time scales. Status: established theorem.
  The theorem guarantees that a sufficient separation exists, not how large it
  must be. Buys: the stability rule for plan cadences (spec 12.2), with the
  threshold set as a measured, conservative design choice.
- **Management by objectives.** Drucker, P. F. (1954), *The Practice of
  Management*; OKRs as practised since. Status: established as practice;
  evidence of effectiveness is mixed and context dependent. Buys: the cascade
  shape only.
- **Change detection.** Page, E. S. (1954), "Continuous inspection schemes",
  *Biometrika* 41, 100-115 (CUSUM). Status: established. Buys: the trigger for
  escalating repeated operational misses (spec 12.4).

The mapping of the three levels onto VSM functions (strategic to Systems 5
and 4, tactical to System 3, operational to System 1) is Pipes' design choice,
argued in spec section 12.1 from Anthony's definitions and Beer's description
of each system. Beer did not define it as such.

## What was rejected, and why

| Idea | Verdict | Reason |
|---|---|---|
| Kleiber's 3/4 law applied to companies | Rejected | Contested in biology (Dodds et al. 2001); its derivation needs fractal supply networks companies do not have; company data show different, sublinear patterns (Zhang et al. 2021). |
| "Companies are like cities, so output scales superlinearly with size" | Rejected | Urban exponents are contested (Arcaute 2013, Leitão 2016) and companies are measured to scale differently (Daepp 2015, Zhang 2021). |
| Free energy principle as the theory of system boundaries | Rejected for the engine | Contested technically (Biehl 2020, Aguilera 2021, Bruineberg 2022). Boundaries are ports, a structural rule that needs no theory. |
| Self-organised criticality inferred from a power law | Rejected | A power-law fit is not evidence of criticality, and most claimed power laws fail proper tests (Clauset 2009, Broido 2019). |
| Turing reaction-diffusion as a model of organisational patterns | Rejected | An analogy without a measurement. |
| Preferential attachment as the explanation of the org graph's shape | Rejected as a claim | Scale-free networks are rare; the degree distribution is reported, not explained. |
| Fractal or phyllotaxis visuals as decoration | Rejected | Anti-slop rule 8. Phyllotaxis is used only where it encodes order and equal area. |
| Finite-time singularity dates | Demoted to exploratory | Shown as "faster than exponential", never as a date. |
| Koopman modes on business metrics | Demoted to exploratory | Sound method; data are usually too short and noisy. |
| VSM as a law | Kept as a design model | Its completeness lint is labelled a heuristic. |
| Requisite variety estimates | Kept as a labelled heuristic | The disturbance and response classes are modelling choices. |
