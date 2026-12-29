# Map a system at several levels

[Open the drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=drive&panel=levels) · [Use the agent procedure](../../src/skills/inspect-levels/SKILL.md) · [Check the solver](../../scripts/verify-levels.py)

## Keep the context while opening a branch

Choose **Map → Levels** in a system with nested components. Set a point limit. See which measurements and connections will be visible before inspecting the result. The limit applies to this drawing. Simulation, evaluation, versioning and sampling still use the whole system.

1. Start with the electric drivetrain and **Checks** at 24 points. Five of eleven measurements are in view. The model has 69 variables, 11 nested system instances and 80 original connections.
2. Search for `cooling.pack.coil.temperature` and choose **Pin**. The winding and its ancestors open. The housing still uses the same thermal mass definition, with its own state and address. It stays folded. Read the chart or move the time cursor. The example finishes at 317.94 K.
3. Inspect the three measurements and 27 connections on the 22-point map. Another 53 connections remain in folded systems. Select a plus sign in the map to open a branch. Selecting a system title enters a smaller boundary.
4. Select **Links** to prioritize local connection definitions. At 52 points, with the winding still pinned, the map displays eight measurements and 62 connections. **Manual** opens only pinned paths. Pinning a variable opens its owner and all parents. A pin on a system opens that system, leaving further expansion to the selected priority.
5. Remove a pin beneath a branch before folding it. The UI raises the limit if a new pin needs more points. A request with an explicit insufficient budget through MCP fails. **Full map** returns to the standard map and its rendering limit.

Use **Save map** before changing boundary, version or page. A map file includes names, paths, connections, the system revision and exact settings. Treat files and diagrams as project information. **Load map** checks the boundary, revision and recomputed result before accepting the file. It does not prove who supplied a file. Exchange the full version separately. **Mermaid** emits the hierarchy visible at these settings with one edge per visible connection and synthetic node IDs. Large diagrams can exceed limits in the receiving renderer.

## Read a branch with one permission

Grant only `inspect_assembly` with `systems:read` on a workspace where the current schema is available. Check the installed descriptor. Each request uses the same authorized version or built-in example. The public lab has no account credentials. Start with a summary.

```json
{"source":"drive","view":"levels","levels":{"settings":{"budget":24,"pin":["cooling.pack.coil.temperature"]}}}
```

The response includes `source`, a content reference beginning with `fs_`. Supply this value as `levels.expected` on later requests. Preserve the original top-level `source`, optional `path` and `levels.settings`. The address of a pin, fold or point is absolute even under a nested path. A changed source is rejected if it no longer matches the expectation.

| Section under levels | Question |
| --- | --- |
| summary | What fits, what stays hidden and what is the smallest feasible limit? |
| profile | How many checks, definitions and open systems fit at each limit? Offset zero starts at the required minimum. |
| branches | Which occurrences use this definition, what does each cost to open and what is its status? |
| points | Which path has this zero-based point ID? |
| links | Which bundles touch the visible path in `levels.point`? Omit the point to list all bundles. |
| connections | Which original wires lie behind the returned zero-based `levels.bundle` ID? |
| mermaid | What does the selected view look like outside the studio? |

Page lists using top-level `offset` and `limit` of 1–40 entries per page. A bundle joins one ordered pair of visible endpoints. IDs only apply to one source revision, boundary and settings. A single drawn line may have several underlying delays, polarities or local endpoints. Inspect those details before inferring causality. Use a separate simulation or experiment for behavioral evidence. A map read never authorizes a change.

On the drivetrain fixture the summary, links touching winding temperature and first underlying bundle used 136, 209 and 110 response tokens respectively with o200k_base. The full book used 5,384. These counts cover compact JSON result bodies. Request text, tool discovery, protocol envelopes and model reasoning are outside this comparison. Prices and real workloads vary.

## Understand the counts

Each part drawn as a point costs one, including each folded system. The selected boundary opens first and contributes all its direct parts. Opening a child with k direct parts costs k − 1 points. An empty subsystem remains folded. The default budget is 24 or the minimum required by the request, whichever is larger. The maximum is 320 or the direct part count if larger. The model validator caps direct parts at 400, expanded parts at 1,600, original links at 4,800 and depth at 32. These are limits on the current implementation. Use smaller boundaries and page the results for large models.

* A check counts once per declared measurement whose variable is visible. Two checks on the same signal still have different purposes. A hidden check still runs.
* Definitions count locally owned links, including inferred formula dependencies. A shared-stock reference adds a visible connection without adding another local definition.
* Shown counts original connections on visible traces. Internal counts connections hidden wholly inside a folded system. Boundary counts connections touching the selected scope but omitted from its internal drawing. Elsewhere counts the rest of the assembly. These four counts add up to all original connections, including references.
* The check priority maximizes visible measurements, then local definitions, then the number of open systems. Link priority reverses the first two criteria. The first differing occurrence in preorder breaks a remaining tie in favor of opening it. Neither objective uses observed failures, hidden severity or line crossings. Pin safety-critical components explicitly.

The implementation adapts the preorder recurrence in [Cho and Shaw, 1997](https://doi.org/10.1287/ijoc.9.4.431). At a node it chooses between opening it and skipping the whole subtree. The open decision consumes the incremental cost. Forced ancestors cannot be skipped. A fold prevents entering its subtree. Infeasible states never win. A table of O(number of occurrences × point budget) time and space also supports a whole page of profile lookups. Each selected limit needs one reconstruction through the tree.

## Reproduce the checks

Run from a checkout with the project dependencies available. The optional numerical cross-check needs Python with NumPy and SciPy 1.12 or newer. Keep generated evidence files local.

```sh
FABRIC1_LEVELS_EVIDENCE=1 npx vitest run tests/unit/levels.test.ts
python scripts/verify-levels.py map-evidence.json
npx vitest run tests/unit/cloud-mcp.test.ts -t "keeps map inspection"
```

The unit suite compares both priority orderings against every feasible drivetrain subset, checks sharing and boundary counts across the sample library and verifies import rejection. The independent checker solves three successive binary integer objectives per test with HiGHS. On 36 library models and one repeated installation with 511 system occurrences, all 1,776 optimum values matched over 592 requests. The browser tests verify four display sizes, keyboard expansion, pinned charts, limit changes, reversible folds, file checks and exported Mermaid. The MCP test uses the normal local workspace fixture. Setting the evidence flag on that test also records its synthetic response bodies in `map-sizes.json`.
