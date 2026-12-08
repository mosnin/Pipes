# The system graph

Status: product thesis, 2026-12-08. The research behind every claim here is in
[docs/research/systems-theory.md](../research/systems-theory.md); the formal
model is [docs/specs/system-graph-math.md](../specs/system-graph-math.md); how
it fits Admetos is [docs/specs/system-graph-admetos.md](../specs/system-graph-admetos.md);
the build order is [docs/roadmap/system-graph.md](../roadmap/system-graph.md).

## The idea in one paragraph

Pipes takes the idea of a knowledge graph and applies it to how a company
works. A knowledge graph says what things exist and how they relate. A system
graph says what each thing **does over time**: what flows into it, what it
holds, what flows out, which feedback loops run through it, and whether it is
doing its job. Every node is a system or a repeatable process. A node can be
opened to show the systems inside it, and those can be opened again, so the
same shape repeats at every level, the way a fractal does. Every node and every
loop carries its own observability (what actually happened, from run traces)
and its own evals (whether what happened was good). Systems improve themselves
by proposing changes, testing them against evidence, and keeping only the ones
that measurably help, under a governance layer that the improving loop can
never touch.

## Words used here

- **System.** Anything with a boundary, inputs, outputs and internal state that
  changes over time: an agent, a workflow, a team, a product, a company.
- **Port.** A typed point on a system's boundary where something enters or
  leaves. The type says what kind of thing flows (below) and in what unit.
- **Flow.** Something moving from one port to another. Pipes has four kinds:
  **material** (things that are conserved: money, tasks, tickets, credits),
  **information** (signals and data that are copied, not used up), **control**
  (one system telling another what to do: a tool call, an approval, a
  setting) and **evaluation** (a judgement about another system: a score, a
  verdict, a claim).
- **Stock.** Something that accumulates: a backlog, a budget, a list of leads.
- **Feedback loop.** A closed chain of cause and effect. **Reinforcing** (R)
  loops amplify change; **balancing** (B) loops resist it.
- **Trace.** The record of one execution: each step, what it called, how long
  it took and what it cost.
- **Eval.** A defined measurement with a decision attached: what is measured,
  how it is estimated, how uncertain the estimate is, and what will be decided
  from it.

## How it extends a knowledge graph

| | Knowledge graph | System graph |
|---|---|---|
| Node | An entity with attributes | A system with typed ports, internal state and a rule for how the state changes |
| Edge | A named relation | A typed flow between ports (material, information, control, evaluation), with a unit, a delay and, for causal links, a sign |
| Time | Mostly absent; facts are true or false | Central; every node has behaviour over time, and the graph can be simulated forward |
| Cycles | Incidental | The point: feedback loops are first-class, labelled R or B, and ranked by how much they drive behaviour |
| Nesting | Usually flat, sometimes a taxonomy | Unlimited: any node opens into a system graph whose boundary is that node's ports, and composition obeys stated laws |
| Truth | Asserted | Observed: traces say what happened, evals say whether it was good, and causal discovery proposes edges nobody drew |
| Change | Edit the facts | Versioned: a change is a new version, tested against the old one before it is promoted |

## Why it is the substrate of an autonomous company

An autonomous company is a network of systems run partly or wholly by agents.
Three things go wrong in such networks, and each is a property of the graph,
not of any single agent:

1. **Nobody can see the whole.** Agents in different products act on one
   another through events, tool calls and shared records. Without a graph of
   those flows, a slow approval queue in one product shows up as missed
   deadlines in another and no one connects them. Pipes builds the org-wide
   graph from what Admetos already knows (each product's declared inputs and
   outputs, and the lineage on every bus event) and overlays measured volumes,
   delays and failures on it.
2. **Loops interact.** A reinforcing loop that grows outreach and a balancing
   loop that limits budget will fight; a delay in a feedback loop turns
   correction into oscillation. These are well understood in control theory and
   system dynamics, and they can be detected: Pipes finds the loops, ranks which
   ones dominate behaviour, and checks the stability conditions that the
   literature gives.
3. **Self-improvement drifts.** A system that optimises its own score finds
   ways to raise the score without doing the job (Goodhart's law). Pipes treats
   this as the central safety problem: improvement is only accepted on evidence
   from data the improver never saw, at a rate bounded by policy, and never by
   changing the rules or measurements that judge it.

## Recursion, and why "fractal" is the right word, carefully

Stafford Beer's Viable System Model says every viable organisation contains
the same five functions (doing the work, coordinating, controlling,
scanning the outside and the future, and setting policy), and that each unit
doing the work is itself a viable system with the same five functions inside
it. That is the formal sense in which a company is fractal: the same structure
recurs at every level. Pipes makes this exact with one rule: **a system of
systems is itself a system.** Composing systems through their ports produces a
system with ports, so a team built from agents can be wired into a department
exactly as an agent can be wired into a team. The mathematics that makes this
hold (operads of wiring diagrams) is stated in the spec, with the laws a test
must prove.

"Fractal" is used for this structural self-similarity only. We do not claim
companies obey biological scaling laws; the evidence for that is weak and the
research dossier says why.

## Observability and evals on every node

Every system and every loop has:

- **a trace view**: runs mapped onto the graph, so a node shows how often it
  ran, how long it took, what it cost and where it failed, and an edge shows
  what actually flowed along it;
- **operational laws** checked against the trace (for example, Little's law
  relates work in progress, throughput and cycle time; when the data violates
  it, either the data is wrong or the system is not steady, and both are worth
  knowing);
- **evals** as nodes of their own, wired to what they judge by evaluation
  flows. A **loop eval** asks whether one loop does its job per iteration. A
  **system eval** asks whether a system serves its purpose, measured only at
  its boundary, so that rearranging its inside does not change the answer
  unless its behaviour changes;
- **evals of evals**: an eval is itself a system and can be judged (does it
  agree with people, can it tell a known-good version from a seeded-bad one,
  is it drifting away from what it was meant to measure).

## Plans on three levels

Strategic, tactical and operational plans sit at three depths of the same
recursion: strategy with the functions that set identity and watch the
outside and the future, tactics with control and allocation, operations with
the work. Each level reviews more slowly than the one below, far enough apart
that the faster loops settle before the slower ones judge them (time scale
separation, the condition under which nested control loops stay stable).
Every step down the cascade says what it expects to achieve, and the level
above grades it: did the work move the metric it was meant to move? Only
persistent misses travel up, and when they do they ask the level above to
reconsider its targets rather than changing anything by themselves. Operate's
goals, roadmaps, sprints and tasks are these plans; Pipes reads them where they
are.

## Recursive improvement

Improvement is a loop like any other, defined once and applied at every level:

1. an agent (or a person) proposes a variant of a system;
2. the variant is screened on development data;
3. it is compared with the current version on held-out data using a sequential
   test that stays valid however often it is checked, so evidence can be read
   as it arrives without inflating false positives;
4. a guard checks that protected measures did not get worse and that the gain
   is not one the variant could have produced by gaming its own metric;
5. the promotion goes to Admetos Govern for approval (or falls inside a
   mandate a person granted ahead of time for small, bounded changes);
6. it rolls out to a slice first, and rolls back automatically if the evidence
   turns.

The loop that improves a system can change that system. It cannot change its
own evaluation data, its acceptance rule, its rate limit or the policy that
governs it. Those belong to the level above, and the top level belongs to
people.

## What this is not

- Not a dashboard with a graph picture on it. Every node has dynamics that can
  be simulated and checked, not just metrics that can be displayed.
- Not "AI that rewrites your company". Changes are proposals, tested and
  approved, with a full record.
- Not pseudoscience. Ideas from nature appear only where they survive scrutiny.
  Each concept in the dossier is marked established, emerging or speculative;
  speculative ideas ship, if at all, as labelled exploratory features.

## How it fits Admetos

Admetos already has the parts this needs: a shared model of record kinds and
links, an event bus whose events carry their causes, an MCP gateway that
checks policy before every tool call, Govern for approvals and mandates, and
claims and verdicts (ADR 0030) as one shape for "did it work". The system graph
uses all of them and adds no new universal kind. Any product or agent can
build, run, observe and evaluate systems through Pipes' MCP tools and events.
Details are in [system-graph-admetos.md](../specs/system-graph-admetos.md).
