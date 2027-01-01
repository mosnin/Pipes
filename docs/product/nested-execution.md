# Nested execution

[Try the research council](https://docs.admetos.si/pipes/lab#/systems?network=research) in a temporary sample workspace. The system contains 28 tasks, 17 component instances and three nested levels under one project. It compares two independent research streams and stops before a human decision. All runs and evidence in this public exercise are simulated.

## Pick a representation

Use System studio when the question is how state evolves, what a change propagates, which interlocks are reachable or how a physical quantity behaves over time. Its feedback, differential equations and event protocols can be cyclic. See [scenario studies](scenarios.md). Use Systems for projects that dispatch work to actual people, agents and pinned workflows. Here, every task must finish or be skipped before a dependent task starts. Across projects, a standing objective can make repeated decisions with a budget and stop conditions. Neither format automatically executes the other.

The structure view draws descendants inside their parent's span. Width is the number of compiled tasks, including conditional alternatives. Select a band or row to descend. Use the breadcrumb to move up. A task selected in the graph or project log can be located with **Selected task**.

In the matrix a row needs a column. A number counts task results delivered across that boundary. W means an ordering constraint without delivery. A plus sign marks a mix of both. Choose a populated cell for counts or a row or column to inspect the component. Use Graph and Tasks for the complete precedence relation.

## Assemble a release

1. Evaluate and publish each source within the same workspace. Keep access to its pinned workflows. A published system can itself contain other published systems.
2. Open **Systems → Combine systems** or choose **Use as component** on a published version. Add a source more than once and label the instances by purpose. Each copy gets independent tasks, leases, votes, approvals and charges.
3. Add connections. By default a new connection in the editor only enforces order. Enable **Share results** to deliver answers to the receiving side. Select individual outputs and inputs. Changing an endpoint or replacing a version resets affected connections to wait only. Every component still sees the project input.
4. Enter a goal and set the overall budget, deadline, concurrency, retry cap and target. Preview the combined structure before saving. The nominal path uses declared durations without contention. One pass counts all tasks once. All attempts includes retries and alternatives. Actual cost depends on the active path and reported charges.
5. Save a draft, evaluate the assembled release and review high-cost, rare and risky paths. Schedule simulation does not grade answers. Use private answer tests where supported. A person must publish the exact version before regular project execution.
6. Start the example and choose **Simulate team**. Review the two branches before deciding. The final task requires the user. A live project instead needs authorized people or connected workers.

An explicit composition can be revised with **New version**. When task schedules or decisions have been learned, affected instances are marked as adapted. A flat edit and a portable task export preserve the executable graph but omit the nesting metadata. Keep the composition JSON and the pinned source versions to reproduce the hierarchy.

## Agent interface

Read the [nest-systems skill](../../src/skills/nest-systems/SKILL.md). Use bare names on Fabric1, or `admetos_call` with the `pipes_` prefix through Admetos. Start with `get_system` using a version ID and an empty string for scope. This returns the local input and output IDs, costs, counts, immediate children, tasks and connections. Use a returned path for a deeper request. Follow the next offset with the same limit. Request full only when you need the underlying tasks, policy or wiring.

The following arguments to `draft_system` use placeholder IDs. Supply published IDs from your workspace. The combination endpoint also accepts a same-workspace parent version for lineage.

```json
{
  "name": "Evidence panel",
  "goal": "Check a public problem twice and compare the answers.",
  "wiring": {
    "parts": [
      { "id": "original", "version": "REVIEW", "label": "First review" },
      { "id": "replica", "version": "REVIEW", "label": "Replication" },
      { "id": "compare", "version": "COMPARE" }
    ],
    "links": [
      { "from": "original", "to": "replica", "mode": "wait" },
      { "from": "original", "to": "compare", "mode": "results" },
      { "from": "replica", "to": "compare", "mode": "results" }
    ]
  }
}
```

Always set mode explicitly. If omitted, the protocol waits without sharing task results. All entries of the target wait for all exits of the source. For results links, optional nonempty `send` and `receive` lists choose which local exits and entries share results. Every other pair becomes a barrier. Wait links take neither list. If two tasks can start independently, omit their connection.

Keep confidential data out of the shared input. A barrier limits what the task packet contains. It cannot isolate a worker who also has permission to read project history or other data sources. Grant the minimum rights needed for the intended independence.

### Contracts and limits

- The compiler snapshots the authorized releases by value, namespaces task IDs and rewrites routing, joins, typed rules, waits and approval dependencies. A conflict in pinned workflow revisions stops the build. Retiring a source prevents new assembly from it. Previously assembled versions retain their snapshots.
- The parent policy covers every instance. There are no separate child budgets or running child project objects. The retry ceiling cannot exceed the smallest component allowance. The execution grant is always checked independently.
- Maximums are 16 direct parts, 96 direct connections, 16 nested levels, 256 component occurrences, 128 executable tasks, 32 dependencies per task, 32 reachable routing paths and 16 workflow revisions. Other request and document limits still apply. Merge conditional exits before linking downstream. Direct cycles are rejected.
- For `get_project`, use the same scope syntax. The returned totals include descendants. Sum siblings and local tasks once. Each span covers the first recorded claim through the last completion, including waits between them. Usage is based on reported receipts. Missing usage is unknown.
- A claimed task contains its instance path, local ID, version and labels. Report using the assigned project task ID and attempt. Bound performers receive local identity and the permitted inputs. They do not receive a version object or all other project outputs.

## Reproducible load study

Run `node scripts/verify-hierarchy.mjs` from the repository root and compare with the [recorded results](review/hierarchy.json). The study builds 16 pairs, each with two independent four-task reviews and an ordering barrier. It uses a declared 1.5% base task failure probability, randomized latency and slow and outage scenarios in the scheduler model.

A training split chooses the smallest capacity whose 95% Wilson lower bound reaches 90% and whose p95 is within 2% of the fastest. All policies use matching draws on separate held-out cases. The 32-slot policy passed 244 of 256 held-out cases with a 34.703 second p95. One slot had a 655.825 second p95. Reducing the deadline to 25 seconds yielded 195 passes. Limiting spend to one attempt for every task yielded 32. Times include early termination. Compare success as well as latency.

In a separate deterministic runtime test every task returned a receipt and 16 blocked connections withheld answers. Charges rolled up exactly. Its virtual clock and token counts are test fixtures. None of these numbers measures a hosted model, external infrastructure or answer quality.

### Design references

David Spivak's [wiring diagrams](https://arxiv.org/abs/1305.0297) motivate substituting a system inside a larger one through defined interfaces. [Vagner, Spivak and Lerman](https://arxiv.org/abs/1408.1598) describe composition for open dynamical systems. Fabric1 uses distinct execution rules for project dependencies and dynamical models. The runtime checks its own finite contracts and makes no claim of a general mathematical equivalence.

## Upgrade a nested instance

Open **Where used** on a published version to see the parents and paths that include it. Open **Change impact** on the enclosing version to [compare one replacement](upgrades.md). Start with the highest level you want to keep. Fabric1 projects all intervening changes, saves only the immediate parent as a draft and leaves every other instance pinned.
