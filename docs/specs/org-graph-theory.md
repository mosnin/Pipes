# The organization graph and its graph theory

Status: removed, 2026-12-14. The `/map` page, its graph library (`src/domain/graph`, `src/domain/orggraph`) and their tests were deleted: the map drew demonstration data only and no surface used the library. This text is kept as a record; it describes code that no longer exists.

Was: specification, 2026-12-08. Decision: [ADR 0010](../adr/0010-organization-graph.md).
Extends [system-graph-admetos.md section 6](system-graph-admetos.md) ("One
org-wide graph") and [system-graph-math.md](system-graph-math.md); it
redefines nothing in either. Build slice: roadmap S13.

The question this answers: how does the whole organization interlink, and
how do its agents run inside it? The answer is one graph per workspace, a
library of graph algorithms over it, and a map at `/map` where each drawing is
chosen by the question it answers.

## 1. The graph

### 1.1 Nodes

| Kind | Where it comes from | Address |
|---|---|---|
| system, agent, stock, tool, data | An app's published S3 system graph (`SgGraph`, `src/domain/systemgraph/recursion.ts`), every node at every depth | `urn:admetos:pipes:system_node:<sgv id>.<S3 path>` |
| app | An installed manifest | `urn:admetos:app:<app id>` |
| team, person | The workspace roster | `urn:admetos:pipes:team:<id>`, `urn:admetos:accounts:person:<id>` |
| mandate | A Govern mandate an agent acts under | `urn:admetos:govern:mandate:<id>` |
| claim | Claims an agent makes and a grader judges | `urn:admetos:<app>:claim:<id>` |

Systems are not a second model. An app's inside is one S3 graph stored as an
immutable `system_version` (`sgv_` plus a content hash, from
`systemVersionIds`), so a node's address never changes under it: a changed
graph is a new version with new addresses. The org level adds only the kinds
S3 lacks: apps, teams, people, mandates and claims
(`src/domain/orggraph/systems.ts`, `fromSystemGraph`).

Each node carries its S2 `Interface`, an optional VSM role and a parent (the
enclosing system, app or team). VSM roles map to plan levels as in
system-graph-math.md section 12.5: S5 and S4 strategic; S3, S3\* and S2
tactical; S1 operational (`planLevel` in `model.ts`).

### 1.2 Wires

Every wire is an S2 wire: a `WireKind` (material, information, control,
evaluation) and a `PortType`, and it must pass rule P1 (`checkWire`) between
the ports on its two ends. A wire that fails is not drawn; it is returned as a
problem with its reason. Wire ids are `urn:admetos:pipes:wire:<kind>.<8 hex>`,
an FNV-1a hash of its ends and ports, so they are stable.

| Source | Wires |
|---|---|
| S3 flattening of each app graph | The true wiring between primitives (law L4), box to box |
| Manifests | One information wire per (published type, subscriber) match |
| Bindings | Which inside node publishes or consumes an event type |
| Gateway receipts | Control wires for tool calls, with counts |
| Bus lineage | Observed hand-offs with counts and mean delay |
| Structure | People to teams and agents, mandates to agents, claims to graders |

A wire may carry a polarity (`+` same way, `-` opposite), a delay in days, a
capacity and a weekly volume. Only counts are read from the bus, never event
data.

### 1.3 Tenancy

`buildOrgGraph(workspaceId, parts)` returns an empty graph if the parts belong
to another workspace, and drops any observation whose `workspaceId` differs.
A test plants a foreign observation and checks it never appears.

### 1.4 Levels

`levelView(graph, depth, focus)` collapses everything deeper than `depth` into
its nearest drawn ancestor. Wires merge by (kind, from, to, polarity); volumes
add, so volume is conserved at every depth, and the wiring between drawn nodes
equals S3's own `levelView` (rule R3). Both are tested.

| Depth | Shows |
|---|---|
| 0 | Apps and teams |
| 1 | The first level of systems inside apps |
| 2 and more | Everyone: people, agents, stocks, tools, mandates, claims |

## 2. The algorithms

All in `src/domain/graph/`, pure, over a `Digraph` of integer nodes with
weighted, signed, delayed arcs. Every result is deterministic: ties break on
node index, and the one randomised method takes a fixed seed. Property tests
(`tests/unit/graph/algorithms.test.ts`) use fast-check with seed `20261208`
and compare against brute force on small graphs.

| Module | Question | Method and math | Cost | Source |
|---|---|---|---|---|
| `components` | Which parts can reach each other both ways? | Tarjan's strongly connected components; condensation into a DAG; Kahn's topological order | O(V + E) | Tarjan 1972 |
| `cycles` | Which feedback loops exist? | Johnson's elementary circuits, capped at 400 loops of up to 12 hops; polarity is the product of hop signs (R if positive, B if negative, unsigned if any hop is) | O((V + E)(C + 1)) | Johnson 1975; Sterman 2000 ch. 5 |
| `feedback` | Which few wires, cut, would break every loop? | Eades, Lin and Smyth greedy ordering; arcs pointing backwards form the feedback arc set. A heuristic, labelled as such | O(V + E) | Eades, Lin, Smyth 1993 |
| `dominators` | Which nodes does work have to pass through? | Iterative dominators over reverse postorder | O(V + E) per pass, near linear | Cooper, Harvey, Kennedy 2001 |
| `articulation` | Which single node or wire, lost, splits the organization? | Cut points and bridges on the undirected skeleton | O(V + E) | Hopcroft, Tarjan 1973 |
| `centrality` | Who sits at the centre, who brokers, who reaches everyone? | Degree and strength; betweenness by Brandes' accumulation; harmonic closeness Σ 1/d(v,u); PageRank by power iteration with damping 0.85; eigenvector; k-core numbers by peeling | O(VE), O(VE), O(k E), O(E) | Brandes 2001; Marchiori, Latora 2000; Page et al. 1999; Batagelj, Zaversnik 2003 |
| `community` | Which groups really work together, whatever the org chart says? | Louvain modularity maximisation, seeded node order, Q = (1/2m) Σ (A_ij − k_i k_j / 2m) δ(c_i, c_j) | about O(E log V) | Blondel et al. 2008; Newman 2006 |
| `flow` | How much can get through, and what caps it? | Edmonds-Karp max flow from a super source to a super sink; the min cut is the cap | O(V E²) | Edmonds, Karp 1972; Ford, Fulkerson 1956 |
| `paths` | Which chain of hand-offs takes longest? | Longest path by delay over the condensation DAG | O(V + E) | Kelley, Walker 1959 |
| `motifs` | Where are feed-forward checks, fans and three-way loops? | Triad counts per node | O(Σ d²) | Milo et al. 2002 |
| `reach` | What does a change here touch, and how many hops away? | Breadth-first search, up or down | O(V + E) | |

Loops are named by polarity and strength within each polarity (R1, R2, B1,
U1 for unsigned). Each loop names its delayed hops and, where one exists, the
hop in the feedback arc set as a place to break it.

## 3. The map

`/map` (`src/app/(app)/map/page.tsx`) is computed on the server: the scene
(`src/domain/orggraph/views.ts`) is plain data, positions included, drawn by
`SceneSvg` with design tokens only. Every layout is deterministic, keeps its
nodes in the frame and has a wide and a compact form (tested). Each view is
picked by the question it answers, not by how it looks.

| Layout (reference sheet) | Question | Algorithm | Default level |
|---|---|---|---|
| Organic Rhizome | What is the whole organization, and who sits at its centre? | Fruchterman-Reingold placement; size by PageRank | Everyone |
| Area Grouping | Which groups really work together, compared with apps and teams? | Louvain | Everyone |
| Radial Convergence | Which dependencies cross between groups? | Louvain, chords | Everyone |
| Segmented Radial Convergence | Does strategy flow down and learning come back up? | Plan levels from VSM roles | Everyone |
| Centralized Ring | Who does one node send work to and receive it from? | Ego network; default centre by betweenness | Everyone |
| Centralized Burst | If this changes, what does it touch, and how far away? | BFS blast radius | Everyone |
| Circular Ties | Which single node, lost, splits the organization? | Cut points (Hopcroft-Tarjan) | Everyone |
| Ramification | What can work not get around? | Dominator tree, as an outline | Everyone |
| Elliptical Implosion | Where is the dense core, and what hangs off the edge? | k-core shells | Everyone |
| Radial Implosion | Who reaches everyone in the fewest hand-offs? | Harmonic closeness rings | Everyone |
| Arc Diagram | In what order does work flow, and which wires run back? | ELS feedback arc set; critical path | Everyone |
| Flow Chart | How much moves, and what caps it? | Sankey ribbons; max flow and min cut | Apps and teams |
| Scaling Circles | Where is work in flight held? | Circle packing by containment, sized by load | All |

Skipped: **Circled Globe** and **Sphere**. Both are 3D; occlusion hides
structure and adds nothing a flat view cannot show (ADR 0009, Rejected).

Loops are drawn on any node-link view when chosen from the loops table: each
hop as a strong wire, its sign beside it, two bars across a delayed hop, and
the loop's name at its centre. Ramification, Flow Chart and Scaling Circles
have no node-link wires to draw a loop on, so they list loops only.

Choosing a node opens its facts, the loops it sits in and its blast radius by
hop. Every view has a text summary under it, a node table sorted by PageRank
and a loop table, so nothing depends on seeing the drawing. Nodes are links
with accessible names; the view and level controls are a select and a
segmented control.

## 4. What the map does not do

The map reads. It never writes a system, promotes a version, grades a claim or
changes a mandate. Evaluation wires (claims and verdicts) are drawn so the
loops that contain them are visible, but evals and promotions run where they
run today (ADR 0007, and Govern for approvals), outside the loop being drawn.
Nothing about another workspace is read.

## 5. Sources

- Batagelj, V. and Zaversnik, M. (2003). An O(m) algorithm for cores decomposition of networks.
- Blondel, V. et al. (2008). Fast unfolding of communities in large networks.
- Brandes, U. (2001). A faster algorithm for betweenness centrality.
- Cooper, K., Harvey, T. and Kennedy, K. (2001). A simple, fast dominance algorithm.
- Eades, P., Lin, X. and Smyth, W. (1993). A fast and effective heuristic for the feedback arc set problem.
- Edmonds, J. and Karp, R. (1972). Theoretical improvements in algorithmic efficiency for network flow problems.
- Fruchterman, T. and Reingold, E. (1991). Graph drawing by force-directed placement.
- Hopcroft, J. and Tarjan, R. (1973). Efficient algorithms for graph manipulation.
- Johnson, D. (1975). Finding all the elementary circuits of a directed graph.
- Kelley, J. and Walker, M. (1959). Critical-path planning and scheduling.
- Marchiori, M. and Latora, V. (2000). Harmony in the small-world.
- Milo, R. et al. (2002). Network motifs: simple building blocks of complex networks.
- Newman, M. (2006). Modularity and community structure in networks.
- Page, L. et al. (1999). The PageRank citation ranking.
- Sterman, J. (2000). Business Dynamics, chapter 5.
- Tarjan, R. (1972). Depth-first search and linear graph algorithms.
