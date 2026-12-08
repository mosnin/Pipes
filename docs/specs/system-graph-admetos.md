# The system graph in Admetos

Status: specification, 2026-12-08. Thesis: [docs/vision/system-graph.md](../vision/system-graph.md).
Formal model: [system-graph-math.md](system-graph-math.md). Admetos references
are to the platform repository's ADRs (`docs/adr/` there) and
`@admetos/contracts`.

The aim: any product or agent in an Admetos workspace can build, run, observe
and evaluate systems with Pipes, and the whole workspace can be seen as one
system graph made of every installed product.

## 1. Kinds: no new universal kind

Admetos has eleven closed universal kinds (ADR 0015, amended by ADR 0016 and
ADR 0030): person, organization, agent, work, document, thread, message,
meeting, run, file, claim. The system graph maps onto them as follows.

| Pipes noun | `is` | URN | Why |
|---|---|---|---|
| `system` (exists) | document | `urn:admetos:pipes:system:<id>` | A system is a written, versioned design. Its card stays its name. |
| `system_version` | document | `urn:admetos:pipes:system_version:<id>` | Immutable, content-hashed like `loop_version`; links `part_of` its system. |
| `system_node` | document | `urn:admetos:pipes:system_node:<sgv id>.<path>` | One node inside a published system version, addressed by the version and its S3 path, so the address never changes under it (ADR 0010). Links `part_of` its system version. |
| `system_model` (ADR 0004) | document | `urn:admetos:pipes:system_model:<id>` | A dynamics model is a document. |
| `loop`, `loop_version` (exist) | document | as today | Unchanged (docs/loops.md). |
| `eval` | document | `urn:admetos:pipes:eval:<id>` | An eval definition is a written spec of a measurement, versioned by hash. |
| `eval_run` | run | `urn:admetos:pipes:eval_run:<id>` | One execution of an eval; links `about` the eval and `about` its target. |
| `variant` | document | `urn:admetos:pipes:variant:<id>` | A proposed system version under test; links `from` the version it was derived from. |
| `run` (exists) | run | as today | Unchanged. |
| `approval_step` (exists) | work | as today | Promotion requests that wait on a person surface through Govern (section 4), not as a new Pipes noun. |
| `claim` | claim | `urn:admetos:pipes:claim:<id>` | ADR 0030's fixed noun; Pipes declares `{kind: "claim", is: "claim"}`. |

**The argument against a `system` kind.** A kind tells every reader what a
record is so it can draw and sort it. "System" is a lens, not a type: a team
(person records), a workflow (document), an agent (agent), a customer
pipeline (work and person records) can each be modelled as a system. Readers
outside Pipes need to draw the record, and they can, under its existing kind.
The system graph refers to records in other products by link: a system node in
Pipes links `about` the record it models (an Operate project, a Scalar
pipeline, a Podium channel). **A `system` kind should be proposed only if** a
second product needs to render system graphs natively and cannot do it by
opening Pipes through the resolver. That has not happened.

**The argument against an `eval` kind.** Outcomes already have a kind:
`claim`, with verdicts. An eval definition is a document; its executions are
runs; its judgements about agents' work are claims. Adding `eval` would split
one concept across two kinds.

## 2. Evals as claims with verdicts

ADR 0030 says: a claim is made by an agent about a record, with a check, a
baseline measured at claim time, and a due date; a verdict is a separate record
by a grader who is not the claimant. Pipes maps the system graph onto it in
three places.

1. **Loop measures** (already planned in Pipes' loop contract): when an
   agent-performed loop run starts, Pipes measures the baseline and makes one
   `measure` claim per measure, graded at the horizon by Pipes' own
   measurement (a `probe` grader). Unchanged.
2. **Improvement claims.** When an agent proposes a variant, Pipes makes a
   claim: subject the variant's URN, claimant the proposing agent, statement
   "Variant X improves <metric> on <system> without worsening <guards>",
   check `{kind: "probe", probe: "pipes.eval.<evalId>", version: <eval version
   hash>}`, `dueAt` the end of the held-out test's maximum duration. The
   sequential test of spec section 6.4 is the probe: a deterministic procedure
   given the data and the eval version. The verdict is `met` (promote-eligible),
   `missed` (futility: no effect found), `refuted` (a guard metric got worse),
   or `unevaluable` (not enough data by `dueAt`, or the protected set's budget
   ran out). `observed` is the estimated effect; `evidence` refs the `eval_run`.
3. **Post-promotion claims.** On promotion, a `measure` claim with direction
   `up` (or `down` for costs) on the primary metric, baseline the incumbent's
   live value, horizon the canary period. The canary's confidence sequence
   grades it.

Rules that carry over unchanged: the claimant never grades (Pipes' probe
does); people are never claimants (a person's variant is tested exactly the
same way, but publishes no claim); claim events carry ids and numbers, never
the variant's content.

This is the same shape as Operate's calibration (a decision carries a claim
measured later) and Symbolic's ShipTruth (verified is `met`, failed is
`refuted`). A system graph spanning those products therefore shows one track
record per agent: Govern's per (agent, version, capability) count from
`claim.graded` (ADR 0030 decision 9) includes Pipes' improvement claims.

## 3. Self-modification goes through Govern, and governance stays outside

Admetos already separates acting from governing: every federated tool call is
asked of Govern before it is forwarded (ADR 0025); a held call waits for
people in Operate (ADR 0026); a mandate pre-approves bounded, repetitive calls
(ADR 0031). The system graph uses these and adds nothing parallel.

- **No MCP tool promotes, activates or changes governance.** As for loops
  today, promotion is a person's act in Pipes (`systems.promote`, people
  only), or a held call approved through Govern.
- **`request_promotion`** is an MCP tool with effect `write`. Org policy in
  Govern (a default policy Pipes ships as a recommendation) answers
  `require_approval` for agents. The call is held; Govern opens an approval;
  people answer in Operate's Inbox; on approval the gateway runs the call and
  Pipes promotes, but only if the variant's improvement claim is `met`, it
  still passes D1, D2 and D6, and its content hash equals the one in the
  request's arguments hash (so what was approved is what runs).
- **Mandates for small changes.** `request_promotion` declares facts (ADR
  0031 decision 2): `system` (urn), `leverage` (enum `12` to `1`, Meadows'
  levels), `changeSize` (count, spec D1 distance in hundredths) and
  `verdict` (enum `met`, `missed`, `refuted`, `unevaluable`). A person may
  grant an agent a mandate such as `action.facts.leverage in ["12", "11"] &&
  action.facts.changeSize <= 50 && action.facts.verdict == "met"`, with a
  calls budget and an expiry. A change to rules, goals or information structure
  (levels 6 to 1) can never be inside a mandate: Pipes refuses to declare such
  a promotion as anything but a held call, and Govern's floor rules still
  apply. A new agent version voids its mandates (ADR 0031 decision 9).
- **Governance never inside the loop it governs.** The improvement operator's
  writable set excludes evals, their data, guards, rate limits, rollout and
  Govern policy (spec D4). In Admetos terms: Pipes declares no MCP tool that
  writes these; they are changed only in Pipes' interface by people with
  `evals.manage` or `improvement.manage`, and Govern policy is changed only in
  Govern by people. Govern is the VSM's System 5 for the whole workspace and,
  through claims, its System 3\* audit.
- **Rollback** (`rollback_system_version`, effect `write`) is allowed to the
  canary guard (a system actor) at once and to agents under the normal policy;
  it only ever restores an approved hash.

## 4. Events

All published through Pipes' outbox (docs/admetos.md), CloudEvents with
Admetos extensions and ADR 0024 lineage, subject the record's URN, data ids
and numbers only.

| Type | Subject | Data beyond the card | When |
|---|---|---|---|
| `com.admetos.pipes.system.created` (exists) | system | | |
| `com.admetos.pipes.system.archived` (exists) | system | | |
| `com.admetos.pipes.system.version_published` | system_version | `systemUrn`, `versionId`, `parentVersionId?` | A version is written. |
| `com.admetos.pipes.system.version_promoted` | system_version | `previousVersionId`, `leverage`, `changeSize`, `claimUrn?` | A version becomes the version of record. |
| `com.admetos.pipes.system.version_rolled_back` | system_version | `toVersionId`, `reason` (closed list: `canary_guard`, `person`, `agent`) | |
| `com.admetos.pipes.variant.proposed` | variant | `systemUrn`, `fromVersionId`, `leverage`, `changeSize` | A variant enters the operator. |
| `com.admetos.pipes.eval.run_completed` | eval_run | `evalUrn`, `evalVersion`, `targetUrn`, `n`, `estimate`, `lower`, `upper` | An eval run finishes. |
| `com.admetos.pipes.claim.made`, `.claim.graded` | claim | ADR 0030 data | Section 2. |
| `com.admetos.pipes.loop.*` (exist) | loop | | |

The causation chain is explicit: `variant.proposed` causes `claim.made`;
`claim.graded` names `claim.made`; `version_promoted` names the gateway's
executed approval event when there was one, otherwise the person's action.
Nothing carries a variant's diff, an eval's data or a metric's underlying rows.

**Consumed** (declared in `events.subscribes`): Govern's
`call_approval.decided` and `.executed` (to close a promotion request),
`mandate.granted`, `.revoked`, `.expired`, `.exhausted` (to show which agents
may make small changes), and, for the org graph (section 6), any event types
the workspace chooses to observe, drawn from the manifests of installed apps,
from a fixed allow-list per app. Observing an event type means counting it per
(source, type, subject kind) and following its lineage; its data is not stored.

## 5. MCP tools

On Pipes' one MCP endpoint (`/api/mcp`), each declared in the manifest with
its effect (ADR 0025), held equal to `tools/list` by the existing manifest
test. Agents in other products reach them through the gateway as `pipes_*`.

| Tool | Effect | What it does |
|---|---|---|
| `list_systems`, `get_system` | read | Systems with their interfaces, children and status at a level. |
| `get_system_graph` | read | The level-k view of a system, with ports, wires, loops and eval status. |
| `get_loops` | read | Loops of a system with kind, polarity, dominance and stability checks. |
| `simulate_system` | read | Runs a version's model forward (pure computation; no side effects). |
| `get_trace_graph` | read | The aggregated observed graph for a window, compared with the designed one. |
| `get_operations` | read | Little's law, utilisation, bottleneck and waits per node. |
| `list_evals`, `get_eval`, `get_eval_results` | read | Definitions and results with intervals. |
| `suggest_edges` | read | Runs causal discovery and returns suggestions; stores nothing. |
| `analyze_scaling` | read | Exponent, power-law and growth fits, with verdicts. |
| `create_system` | write | A draft system, optionally `about` a record in another product. |
| `add_subsystem`, `connect_ports` | write | Edit a draft version; typing rules apply and refusals name the rule. |
| `publish_system_version` | write | Freeze a draft as an immutable version. |
| `record_observations` | write | Ingest observations (ADR 0006) for systems the caller may write. |
| `create_eval_draft` | write | A draft eval definition. Activating it is a person's act (`evals.manage`). |
| `run_eval` | write | Run an active eval on its declared data. Cannot change the eval. |
| `propose_variant` | write | Enter a variant into the operator; makes the improvement claim. |
| `request_promotion` | write, with facts | Section 3. Held by Govern for agents unless a mandate covers it. |
| `rollback_system_version` | write | Restore the previous approved version. |
| `accept_edge_suggestion` | not offered | People only, in Pipes. |

Every tool is a write metered as such except reads, as today. Tool arguments
never include protected-set data; `get_eval_results` on a protected eval
returns only verdicts and intervals, never per-unit results.

## 6. One org-wide graph

Admetos already knows, for every installed product, what it publishes
(`events.publishes` in its manifest), what it consumes (`events.subscribes`),
which tools it exposes and with what effect (`mcp.tools`), and which nouns it
holds (`objects`). That is an interface in the sense of spec section 1:

- **outputs** are published event types (information flows) and tool results;
- **inputs** are consumed event types and tool calls received (control
  flows);
- **evaluation flows** are `claim.graded` events and verdicts about another
  product's records;
- **material flows** are wallet credits and spend (ADR 0017) and work items
  handed between products (an Operate task created from a Podium action item).

So the top level of a workspace's system graph is **computed, not drawn**:
one system node per installed product, one wire per (publisher type,
subscriber) match, plus tool-call wires observed through the gateway's
receipts. Bus lineage (`causationid`, `correlationid`) gives observed edges
with volumes and delays. People then open each product node and model its
inside, or let the product publish its own.

How the products in the map become systems at the next level down (examples,
not commitments for those products):

| Product | Its system graph, in outline | Natural evals |
|---|---|---|
| Operate | Stocks of open tasks per project; flows of creation and completion; the approval queue as a queue node (Little's law); calibration claims as evaluation flows. | Cycle time, approval wait, calibration score of decisions. |
| Podium | Meetings and channels as systems producing action items (a flow into Operate); the floor manager as VSM System 2 (coordination between speakers). | Share of action items that become done tasks; floor conflicts. |
| Scalar | A deal pipeline as a chain of stocks with conversion flows; enrichment as a loop with an accuracy probe (Scalar's rule: never attach the wrong person). | Conversion rates per stage, enrichment refutation rate. |
| Symbolic | Its own operating loop (intent, context, scope, model choice, execution, verification, repair) is already a system graph; ShipTruth verdicts map to claims. | Verified share, time from intent to verified. |
| Govern | System 5 (policy) and System 3\* (audit) for the whole workspace: approvals, mandates, agent records. | Approval latency, held-call outcome mix. |
| Company OS | Documents of record and SOPs; an SOP links `same_as` the Pipes workflow that runs it. | SOP coverage of recurring work. |
| Stored | System 4 memory: what agents learned, read by loops. | Recall usefulness (does a retrieved fact get used). |
| Cadre | Agent teammates as agent systems with harnesses (agent loop level 3). | Per-agent loop evals. |
| Marketer, TellMe, Everest | Campaign, intake and support loops; Bass-type adoption and response flows. | Response time, resolution, campaign lift with sequential tests. |

**Plans.** Operate is the record of the workspace's plans; Pipes places them
on the three plan levels and grades their cascades. The mapping of Operate's
goals, plan decisions, roadmaps, execution plans, projects and milestones,
sprints and tasks onto strategic, tactical and operational, and the five
consistency rules between the two products, are in
[system-graph-math.md section 12.5](system-graph-math.md). In Admetos terms:
Pipes consumes Operate's goal, roadmap, sprint and task events for the
workspace's plan graph (counts and ids only), links each plan node `about` its
Operate record, and turns escalations into Operate plan questions linked
`from` the Pipes review. Pipes never writes an Operate plan.

None of this requires those products to change to begin with: the top level
comes from manifests and the bus. Each product can go further by publishing
observations (ADR 0006) for its own systems or by calling Pipes' MCP tools.

The graph itself (nodes, `system_node` addresses, wires and levels), the
graph-theory library run over it and the map that draws it are specified in
[org-graph-theory.md](org-graph-theory.md) (ADR 0010). An inside node's
address is `urn:admetos:pipes:system_node:<sgv id>.<path>`: the published
`system_version` and the node's S3 path.

## 7. Conformance

Pipes' manifest test (`tests/unit/admetos-mcp-manifest.test.ts`) already holds
the manifest equal to `tools/list` and validates it against `AppManifest`.
The vendored conformance kit (in the repository since the "One MCP endpoint"
merge) adds, for this work:

- `objects.events-name-their-record` for every new event type;
- `claims.events-valid` (kit 0.4.0) for `claim.made` and `claim.graded`,
  including the independence rule (the grader is Pipes' probe, never the
  claimant);
- a Pipes test that `request_promotion` declares its facts and that no tool
  that writes evals, guards or policy exists in `tools/list`.

## 8. Open questions

1. Whether Govern's per-agent claim record should gate mandates automatically
   (ADR 0030 leaves policy use to a later ADR).
2. Whether the org-wide graph's top level should be computed by the platform
   (it holds every manifest) rather than by Pipes. Pipes computes it now
   because it owns the graph; moving it would need a platform ADR.
3. Whether Pipes' ingest attributes (`pipes.*`) should join Admetos' closed
   span attribute list so other products can bind their spans to Pipes nodes
   without a mapping step.
