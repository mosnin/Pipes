# Trace a dependency across work

Open [the delivery example](https://docs.admetos.si/pipes/lab#/map?view=trace&example=dispatch) or choose **Graph of work → Trace dependencies** on a saved record. Use this view to decide which projects, measurements or decisions deserve a second look when a source changes.

## Follow a decision

1. Start at **Offer ranking**. In **Impact**, open the **Delivery promise** project. The system inside Dispatch desk feeds another system that launches the project. The inspector separates records with identical names by kind and identifier.
2. Hide the Delivery promise **system**. The project and one evaluation disconnect. The benchmark still compares Dispatch desk directly. Select the benchmark to inspect this surviving route. Hide Dispatch desk as well and four records disconnect. The remaining evaluation still refers to Offer ranking. The two hidden systems count separately.
3. Choose **Reset test**. Open the project and choose **Trace origins**. You can now follow the sources behind the project, including Service selection and Arrival check.
4. Open **Direct links and evidence** before deciding what to repeat. Check the referenced version, the underlying evaluation and the project's actual state. An archived source, a permission boundary or a recent-history cutoff may hide other paths.

The example creates isolated sample records in the current tab. On real work, exploring and hiding records makes no change to the workspace, the graph projection or a running service. For signal propagation *inside* one assembly, use [port checks](port-context.md). For a live design under simultaneous hazards, use [protection planning](protection.md).

## Read a route

Impact follows a source toward a record that uses it, was derived from it, or was produced or selected by it. Origins reverses that direction. The inspector preserves the stored verb. For instance, the impact route from a workflow to a run reads **← executes** because the run executes the workflow.

| Direction in Impact | Stored verbs |
| --- | --- |
| Follow the stored arrow | launches, tests, selects |
| Reverse the stored arrow | uses, derived from, evaluates, executes, pursues, child of, compares, reviews |

A comparison can refer to a baseline and a candidate. A related benchmark may contain zero observations. A reference alone establishes neither a runtime call nor a causal effect.

- **Hops** is the fewest directed steps. Two labels between the same pair count as one step and remain visible in the inspector.
- **Paths** counts all shortest record sequences. Page through them in the inspector. A route number begins at one. Ties use the sorted predecessor keys starting from the destination. Large counts use a shortened display. MCP returns exact decimal strings.
- **Required** means every route from the chosen start to this record passes through that intermediate record, including longer routes. One shortest path alone does not prove necessity.
- **Loss** counts other currently reachable records that would disconnect if this record were also hidden. Restore a record to measure its contribution in a different combination. Adding the individual losses can double count overlaps or miss a joint failure.
- **Hidden** records are the assumptions of the test. **Disconnected** records were reachable before the test and have no remaining route. **Longer** means the shortest surviving route gained hops. **Fewer paths** means the minimum length stayed the same and some shortest routes disappeared. An unchanged row can still lose a longer alternative.

The diagram keeps the original hop counts to make the two cases comparable. A highlighted prior route explains an unavailable record. A dense diagram shows at most four records in each of six columns around the selection. Use the list, search and inspector for the complete result in the current window. Phones show the same selection vertically. The search and filters affect the list alone.

## Use the same calculation from an agent

The [trace-dependencies skill](../../src/skills/trace-dependencies/SKILL.md) uses `get_work_graph` with `runs:read` and `systems:read`. Start with a kind and a record ID from the current workspace.

```json
{"focus":"project:<id>","trace":{"direction":"origins"}}
```

Review `window`, including lists at their limit and partial assembly history. Save `expected` and carry it with the same focus and direction. Request only the needed rows. The following request selects records whose absence would break some other route.

```json
{"focus":"project:<id>","limit":4,"trace":{"direction":"origins","expected":"<value from summary>","show":"list","filter":"via"}}
```

Follow `next` as `trace.offset`. A page returns up to twelve entries. A record number `n` refers to the whole sorted window, starting at one. It is independent of row order, filtering and paging. Keep a full key for a later session. Use `target` with `show:"path"` or `show:"losses"`. An intermediate `required:true` is necessary on every route. In a path, `<` reverses a stored verb and `>` follows it.

Use `omit` with up to sixteen distinct linked record numbers or keys. Keep the original reference and repeat the same omissions on every page. Check the summary, request `filter:"changed"` on a list, and compare a path with `original:true` when needed. The UI prepares one such request under **Scope and agent request**. Sample IDs work only in the tab that created them.

The reference binds the workspace, direction, start, window, record identities, kinds, states and oriented links. This permits safe reuse of record numbers while comparing omissions. It does not attest to titles, task payloads, permissions or operational freshness. Refresh the summary if the reference changes. Reauthorize every call. Query shared Admetos references or a depth-limited neighborhood separately. Do not infer authority to launch, cancel, publish or edit work.

## Algorithm and checks

Breadth-first traversal counts shortest paths with arbitrary precision. A reverse walk uses these counts to skip entire groups when selecting a route by rank. The separate all-route analysis computes immediate dominators by intersecting predecessor chains to a fixed point in reverse postorder, following [Cooper, Harvey and Kennedy, *A Simple, Fast Dominance Algorithm*, figure 3](https://www.cs.tufts.edu/comp/150FP/archive/keith-cooper/dom14.pdf). Strict descendants in that tree give the exact single-record loss for the current omissions. Joint omissions rebuild the reachable graph and the tree. Bounds are 2,000 records, 100,000 reference edges and 12 million intersection steps per pass. Exceeding a bound stops the answer.

- Run `python3 scripts/verify-work-trace.py` with NetworkX available. An independent enumeration checks all 4,096 simple directed graphs on four labelled records and 384 larger examples. It compares 18,014 record results across 6,970 reviews and checks 14,309 ranked paths.
- Run `lean kernels/structure/WorkTrace.lean` with Lean 4.37.1. The removal model establishes monotonicity, required-record semantics and shortest-length consequences. It assumes a given family of routes. It does not verify the TypeScript implementation or any identity provider.
- Run `npx vitest run tests/unit/work-trace*.test.ts tests/unit/graph-check.test.ts` for scope changes, high multiplicity, long chains, examples and transaction behavior. See [the operator guide](cutover.md#check-an-optional-neo4j-projection) to test an optional Aura projection. The trace itself runs on authorized records even when the projection is unavailable.
