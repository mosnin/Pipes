# Compare the public behavior of nested systems

[Try five request desks](https://docs.admetos.si/pipes/lab#/studio?example=desks&view=interfaces) · [Agent instructions](../../src/skills/compare-interfaces/SKILL.md) · [State machines](state-machines.md) · [Architecture search](architectures.md)

A support desk promises that a customer can cancel until a decision arrives. The desk delegates each request to a team and the team delegates it to an agent. The proposed agent sometimes seals the request while preparing a decision. A log of successful cancellations can look fine while that promise is already broken.

## Reproduce the difference

In **System studio → States → Interfaces**, keep **Standard desk** on the left. Choose **Peer** and **Boundary**. Each machine has three public phases. Their internal states and possible next actions differ.

| Candidate | What happens after submit | Why it matters |
| --- | --- | --- |
| Express desk | Cancellation is available in one of two possible internal states. | A customer whose request has been sealed cannot cancel. |
| Checked desk | Both internal states accept cancellation. | The preparation step does not change public choices. |
| Polling desk | The agent can keep preparing forever. | Approval remains possible, but a new private cycle can prevent a decision. |
| Review only | Escalation is possible. Direct approval is absent. | A caller that accepts either answer can use this desk. A peer that joins approval cannot. |

1. Choose **Express desk → Paths**. The public history contains one event, `submit`. Move back from the refused cancellation to inspect the private preparation and both state vectors.
2. In **Choices**, compare the counts for `cancel`. **1 / 2** measures state coverage. The model assigns no probabilities. Follow an explored event, inspect a concrete state and return to its parent pair.
3. In **Diagram**, take `submit`. A dashed edge means the hidden state can change readiness. Paste `submit cancel` to see that acceptance was possible. Paste `submit approve submit` to stop at event three. Choose `reset` to replace the impossible suffix. Switch sides to compare exported models.
4. Select **Review only** and switch between **Caller** and **Peer**. Choose **Checked desk** and switch visibility to **All events**. Preparation now counts as public behavior.
5. Return to **Boundary** and **Peer**. In **Review**, inspect the comparison through the enclosing system. Copy to the local draft and undo. The desk count and its original capacity stay fixed. The example grows from 576 reachable combinations to 768 while its root comparison closes with 243 observation pairs.

The five designs and their nominal capacities are synthetic. The comparisons do not estimate throughput. Run [timed scenarios](scenarios.md), continuous [stability checks](stability.md), failure analysis and evaluations on the proposed version separately.

## When a dispatcher can only see some signals

[Choose readings](sensor-policy.md) to synthesize a controller under a clocked report contract. That setting reports every transition. A private step in this comparison can occur without a public tick. Reconcile the two observation contracts first.

## Decide who controls each event

Extract the selected occurrence and compile the synchronizations inside it. Address a nested installation by its full path. Two installations of the same definition can have different surroundings. All external actions count as inputs, including those below the boundary. Other exported actions count as replies. Non-exported actions are private unless **All events** is selected. Matching public event IDs must agree on ownership.

A position is a pair of sets. Each set contains every concrete state reachable by the same observed history, closed over zero or more private steps. Inputs or replies can be absent, possible in some states or available in all. The search also observes four conditions.

| Observation | Interpretation |
| --- | --- |
| `#wait` | A quiet state is waiting for an input. Observing quiet narrows the set and the trace can continue. |
| `#done` | Completion is possible. |
| `#stuck` | An unfinished state has no transition. |
| `#spin` | Private transitions alone can continue forever, even if a reply is also possible. |

The last three observations end a history. No fairness assumption forces an agent to leave a cycle.

**Caller** checks a directional service contract. At each admitted history the candidate must accept every input guaranteed by the reference. The candidate may offer only replies and observations the reference permits. Continue through those candidate replies, possible waiting and guaranteed reference inputs. A conditional reference input carries no caller guarantee. A caller pass does not guarantee that every reference reply remains possible.

**Peer** checks both sets of possible events, plus immediate readiness in every state for each public action, in both directions. Continue through all possible shared events except terminal observations. This stronger check matters for peers that synchronize on a reply. It concerns this observer model. Arbitrary hidden-state predicates, scheduling assumptions, wall-clock time and physical behavior are outside that contract.

The [comparison](../../src/domain/studio/interfaces/compare.ts) uses breadth-first search. The first difference has a shortest public prefix. Private expansions on the two sides illustrate one concrete run each. The passing certificate is a closed relation. The separate [checker](../../src/domain/studio/interfaces/proof.ts) verifies obligations and successors or replays the difference. An incomplete exploration supplies no pass.

## Reuse a checked design

**Export evidence** binds both release IDs, paths, direction, visibility and proof. Reopen it with **Check file** against the original source. The app derives the result again. A reference beginning with `fip_` detects drift. Anyone can compute one, so it cannot attest authorship or authorize execution.

**Copy protocol to draft** is intentionally narrow. It requires a successful peer comparison between separate installations in the same source with matching relative instance trees. It preserves the receiving structure, equations, nominal parameters and existing safeguards. The edit changes event logic at one installation. Affected definitions are isolated from other uses. The check rejects changed guards, interlocks, counters, rotations or rules and reviews predicates in enclosing systems that can inspect the changed implementation. It checks the old and new enclosing machines through the root, including progress findings and public agreement. An incomplete comparison, changed source, uncertain dependency or failed enclosing check blocks the copy. Architecture search retains its own compatibility checks.

Save a new version for review. Compare baseline and candidate against identical inputs. Retain the source revision, event evidence and evaluation records with the change request. Publishing, assigning a controller and operating equipment each require separate authorization.

## Exchange the event model

**Export event model** gives a minimized deterministic observer in JSON. State indices begin at zero, so index zero is S1. Each row lists public event IDs, readiness and a successor. Missing `to` ends the history. **Export Mermaid** describes the same graph as a state diagram. The four observations omit the leading hash in the drawing. Treat both as disclosures of behavior and review the public names before sharing. Expanded visibility includes local events.

The [reducer](../../src/domain/studio/interfaces/reduce.ts) first partitions by immediate observations and readiness. It splits by labeled predecessors until future choices agree, then checks every member against its representative and numbers reachable classes in public breadth-first order. The `fob_` identifier covers event IDs, ownership, readiness and transitions. It omits private state names and the concrete grouping. It cannot identify a particular implementation or replace a release ID.

## Use one read tool

Call `simulate_assembly` with this input. Through Admetos, discover the installed name first, normally `pipes_simulate_assembly`.

```json
{"source":"desks","interfaces":{"plan":{"reference":"standard","candidate":"express","relation":"peer","visibility":"boundary"}}}
```

Keep the plan and return the exact `expected` reference inside `interfaces`. Add `"show":"history"` for the shortest path or `"show":"follow","history":["submit","cancel"]` for an observed sequence. Use `side` equal to `before` or `after` for a specific model. The diagram, history and concrete vector are separate views. Page with outer `limit` and `offset`. Supply `other` for a second readable source. Use the empty string as the root. Each source must be accessible in the caller's workspace. No copy crosses sources.

Agents can check up to 512 events per request. Browser histories accept up to 12,000 events and enforce a character budget for the model. An impossible event stops the replay. An accepted conditional input narrows the state estimate and supplies no guarantee for another attempt.

## Limits and independent checks

Each finite search is bounded by 24,000 reachable vectors, 2,000,000 state entries, 120,000 transitions and separate work limits. A comparison accepts up to 12,000 observation pairs, 180,000 state memberships, 150,000 shared transitions and 5,000,000 inspection units. The local copy limits changes to twelve definitions and bounds the review through the root. Evidence files are limited to 3 MiB. Split large models at genuine system boundaries and check the enclosing context before combining conclusions.

- [Input failure refinement](https://arxiv.org/abs/1909.13604) motivates the distinction between a promised input and a possible reply. This implementation adds explicit private divergence and a separate peer contract.
- The [Lean 4 statements](../../kernels/interfaces/Refinement.lean) establish abstract certificate and composition properties under the stated observer hypotheses. They leave the parser, compilation, runtime and physical assumptions outside the proof.
- [Independent enumeration](../../scripts/challenge-interfaces.py) compares 729 small designs in every ordered pair under both relations. The 1,062,882 checks cover this finite family. [Observer tests](../../tests/unit/interface-observers.test.ts) also exercise long cycles and distinguishability. These are reproducible model checks, with no claims about production traffic.
