# Test a route between systems

[Check shared causes](causes.md) when multiple paths depend on one installed address, design, system or set of overlapping failures.

In the [drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=structure&from=shaft&to=motor), shaft speed reaches the motor directly and through the controller. Both paths start at the same quantity. Count them as two independent **wire** paths and one shared starting point. Neither number tells you the motor's reliability.

## Choose a boundary

1. In **System studio → Structure** choose **Trace routes**. Choose the start and destination on the diagram or search by name or address. To compare two copies of the same part, use their full installed addresses. Endpoints may represent individual quantities or entire systems. Neither can contain the other. Each must contain at least one quantity.
2. To restrict a study, open a system in Structure first. A route must stay inside this boundary. The start set contains all quantities in the first part. Reaching any quantity of the destination is sufficient. Use individual quantities for a specific engineering question.
3. Choose **Wiring** to follow resolved connections in their declared direction. Choose **Influence** to direct a withdrawal toward the stock it lowers and omit material connections to the environment. Both can include inferred links, initial conditions and feedback. Reversing endpoints is a different question from changing the direction rule.
4. **Layers** and **Rings** group wires by the displayed endpoints. The arrow follows the tangent of a highlighted line. The diagram spaces arrows apart and limits them to 180. Select a line for its underlying wires. Counts inside larger folded parts show highlighted wires entering, leaving and staying inside. The exact path count uses the full graph at every depth.

## What survives a failure?

The drivetrain has 75 active influence wires. In **Paths**, the one-wire route follows `shaft.omega` to `motor.omega`. The other path takes seven wires to `motor.supply`. These are two simultaneously possible, wire-disjoint routes. A route can visit the same subsystem several times through different ports.

| Inspector evidence | Drivetrain result | Meaning |
| --- | --- | --- |
| Cut nearest start | 76 and 77 | Removing both blocks every route. |
| Cut nearest destination | 74 and 77 | Another equally small separation exists. |
| Every minimum cut | 77 | Every smallest solution includes this wire. |
| Some minimum cuts | Six wires | For example, open 76 to compare a smallest cut with it and a smallest cut without it. |
| No minimum cut | 68 wires | Any one of these can be omitted without lowering the count. |
| Pairs | 6 with 4, 8 or 11 | Either wire in each pair alone preserves both routes. Omitting both leaves one. |

Choose **Rehearse cut** or open an individual wire to omit it. Use **Pairs → Find pairs** for jointly damaging failures among individually neutral wires. The scan works in short batches. Pause and resume on larger graphs. The running total covers only completed candidates. A wire can have partners already counted under another row. **All partners** lists them in either order. Use **Wires → Omitted** to restore one wire or choose **Restore all**. A new direction clears the exclusions. Changes are local to the route study. They never alter equations, deployments or the simulation.

## Why a drawing can mislead

[Methods review](https://docs.admetos.si/pipes/lab#/studio?example=research&view=structure&from=screen.first&to=screen.err_a&shape=rings) has a six-line route in the folded diagram. The path enters through `methods.volume`. Choose **Show reachable quantities** to see it also reaches `methods.speed`. The next line requires `methods.miss`. No directed connection reaches it inside this fold. In **Folds**, choose **Expand all levels**. The apparent route disappears. The resolved count has been zero throughout.

In the [service company](https://docs.admetos.si/pipes/lab#/studio?example=company&view=structure&from=team&to=sales), the shortest displayed route from staffing through finances to sales breaks inside `budget`. Entry at `budget.employed` cannot reach `budget.spend`. A different resolved route uses seven wires. Open **Paths** to inspect it.

For one shortest sequence of displayed parts, Fabric1 follows all compatible input wires, closes the set under directed wires internal to the current part, then checks every eligible exit. The first step with no continuation is the reported break. There may be other shortest drawings. **Connected by a detour** means a resolved route exists despite the failed sequence. **Apparent route only** means none exists. **No route** means the drawing also has no path.

## Read only the evidence you need

Use the [trace-routes skill](../../src/skills/trace-routes/SKILL.md) with `inspect_assembly` and `systems:read`. For private work, use a version the principal is permitted to read. Use `path` for a narrower boundary. Keep the endpoint addresses absolute.

```json
{"source":"drive","view":"structure","structure":{"focus":"shaft","to":"motor","depth":1,"direction":"influence"}}
```

The default summary includes the source digest, verdict, disjoint path count, minimum cut size, three membership counts, omissions, original count, projection break and the number of pivot checks. Set `structure.expected` to that digest. Use the same boundary, endpoints, direction, depth and exclusions when following an ID. Pinning is required for ranks, nonempty omissions, route and hop IDs and following pages. Restart if the source changes. The digest identifies the assembly, so the caller must also keep the study settings fixed.

| Question | Value of `structure.section` | Extra field in `structure` |
| --- | --- | --- |
| Which routes prove the lower bound? | `routes`, then `steps` | `route` for steps |
| What is a matching smallest cut? | `near` or `far` | |
| Which wires occur in all, some or no minimum cuts? | `always`, `sometimes`, `never` | |
| Can a smallest cut include or avoid this wire? | `including` or `omitting` | `rank` |
| Which paired failures matter? | `pairs`, then `partners` | `rank` for partners |
| What did the folded drawing connect? | `hops`, then `bundle` | `link` for bundle |
| What failed at the break? | `entries`, `reachable`, `needed` | |
| What was excluded or available? | `omitted` or `inventory` | |

Follow `next` with the top-level `offset`. Request small pages with `limit`. For paired failures, sum the assigned counts in `pairs` only. Each pair is assigned to the first of its wires on the listed paths. A `partners` query accepts any individually neutral active wire and returns all its partners. To check a pair, set `structure.omit` to both ranks, for example `[4,6]`. Compare `disjoint` to `baseline` for the complete graph or to a saved earlier summary for incremental loss.

**Save study** writes `fabric1.separation.v1` JSON containing the source digest, scope, settings, omissions, routes, both partitions, wire classifications and the folded path. It omits the full model, raw measurements and pair table. **Load study** requires the same assembly and boundary, recomputes the evidence and checks canonical equality. A file is limited to 2 MiB. Keep the original system separately and protect identifiers and relationships. This check establishes consistency with that source. It cannot authenticate an author or authorize an action.

## How the bounds work

Each installed wire costs one unit. Parallel and opposite wires have separate ranks. The start and destination sets connect to artificial terminals with capacity larger than all real wires together. A blocking-flow search on this directed network yields an integral flow. Decomposing its positive support yields paths. Cyclic flow contributes no extra paths.

A path must cross every separating boundary. Wire-disjoint paths therefore require distinct removals. A boundary cutting exactly as many wires as the path count proves both numbers optimal. Each study rechecks the paths and the near and far cut witnesses without relying on the optimization search.

For residual source-reachable set L and vertices R that can reach the sink, the two extreme source sides are L and the complement of R. Every minimum source side is closed under residual reachability. A wire from L to R is in every smallest cut. A different wire can appear in a minimum cut exactly when it is saturated, its tail is outside R, its head is outside L and its endpoints belong to different strongly connected components. Closing L together with its tail gives a witness. A minimum cut avoiding the wire, when possible, is one of the two extreme cuts.

For a candidate pair, at least one failure must touch a listed path. Otherwise all those paths survive. If this first wire lies in no minimum cut, remove it and reroute its unit from tail to head in the residual network. An equally large flow avoiding the wire exists, and the difference of the flows is a circulation. This gives the required residual path. Reclassifying the remaining neutral wires finds exactly the partners that now belong to a minimum cut. A full scan takes one linear graph pass per neutral wire on the listed paths after the original solve. The browser stores counts and an example per hit, then computes the requested partners on demand.

These statements concern structure. Common causes, capacities, delays, direction of response, cancellation, operating limits and quality require separate evidence. For event probabilities, see [reliability](https://docs.admetos.si/pipes/reliability) and [outage risk](https://docs.admetos.si/pipes/outage-risk).

## Reproduce the checks

- Run `npx vitest run tests/unit/separation.test.ts`. The tests enumerate every partition and all 24,576 wire choices in the 4,096 directed simple graphs on four vertices. They also compare 2,072 ordered top-level pairs across the examples, test a 1,599-wire chain and test 4,800 parallel wires.
- With NetworkX 3.4 or later and the repository dependencies, run `python3 scripts/verify-separation.py`. A separate preflow-push solver recomputes optima with capacity increments and decrements for each wire, then removes every pair of individually neutral wires. The reference run covered 70 assembly and direction combinations plus 384 generated multigraphs. It checked 9,725 wires and 176,139 pairs, including 310 damaging pairs, in 196,043 solves.
- Run `lean -DwarningAsError=true kernels/structure/WireSeparation.lean` with Lean 4.37.1. The file proves optimality given valid matching witnesses, the need to touch the original packing and the one-path loss bound after a neutral first failure. Its assumptions concern the graph witnesses. The parser, residual implementation and physical behavior remain outside the proof.
- The authenticated MCP test in `tests/unit/cloud-mcp.test.ts` checks the one-tool grant, paging, failures, foreign operations and revocation. `tests/e2e/route-separation.spec.ts` covers both layouts, exclusions, detours, restoration and rejected evidence at four viewport widths.

## Reading

- [Princeton, Network Flow I](https://www.cs.princeton.edu/courses/archive/spring13/cos423/lectures/07NetworkFlowI.pdf) covers the flow and cut witnesses.
- [Picard and Queyranne, On the structure of all minimum cuts in a network and applications](https://doi.org/10.1007/BF01581031) is the source for the residual closure characterization.
- [Baswana and Bhanja, Vital Edges for (s,t)-mincut](https://arxiv.org/abs/2310.12096v4) covers sensitivity in directed graphs and revisits the unweighted setting. Fabric1 uses the simpler unit-cost case and a second residual pass for paired losses.
