# Check an installed interface

[Compare two tanks](https://docs.admetos.si/pipes/lab#/studio?example=water&view=structure&ports=delivery&fromPort=depth&toPort=stored&expect=no-return) · [Follow the motor circuit](https://docs.admetos.si/pipes/lab#/studio?example=transfers&view=structure&ports=primary.motor.armature&fromPort=voltage&toPort=emf&shape=rings) · [Inspect a shared battery](https://docs.admetos.si/pipes/lab#/studio?example=grid&view=structure&ports=north.clinic&fromPort=charge&toPort=level&shape=layers)

Two tanks use the same definition. Only the delivery tank sends its level to a controller that can affect its storage. The difference is in the installation.

## Compare copies

1. Open **Structure → Port checks**. Choose a component and the outer scope that may connect its ports. Select **Influence** for effects in the equations or **Wiring** for the physical direction of each wire. Influence reverses a stock withdrawal edge and excludes material links to the environment.
2. In the water example select the row `depth` and column `stored`. The row is the start. The delivery tank has a five-wire host path through `dispatch.level`, `dispatch.policy`, `dispatch.rate` and `transfer`. The source tank has no corresponding path.
3. Choose an installation to recalculate its matrix. Click **Show map** to follow a path in Layers. Try Rings for a system with several levels. Select a wire in Path to highlight it. Folded connections may contain other wires. The list preserves the exact order and rank in this revision.
4. Open **Rules**. The example forbids that path through a surrounding system. One copy fails, so the family fails. Select the source tank and change Scope to the source tank alone. One copy passes in that scope. The narrower question omits the controller and the second tank.
5. Use **Save rules** to carry requirements into another system, or **Save review** for the evidence at this exact revision. Keep the system itself. Both exports can include information about your design. Treat them as workspace data.

### Read the matrix

| Cell | Meaning |
| --- | --- |
| Local | A path stays inside the component. |
| +1 | The parent is the nearest host with a path that touches at least one outside wire. |
| +2 or higher | The path needs that many enclosing levels. |
| Both +2 | A local path exists, and a different path requires two levels up. |
| – | The selected scope contains no positive directed walk between these bindings. |
| ? | A binding is beyond scope. Choose a wider boundary. |

A dot marks two ports bound to the same physical quantity. Every path needs at least one wire. A diagonal or dotted cell with a path therefore indicates a real directed cycle. Repeated quantities and wires are allowed in a walk. A feedback path can pass through intermediate components more than once.

**Try the motor.** Start at `primary.motor.armature`. A host path from voltage to current needs two levels up. The one to back electromotive force (`emf`) needs three. Select `primary` as Scope and the latter disappears. Restore the outer scope to see the route through the common shaft.

**Try shared storage.** The north clinic exposes an inlet to the battery at `energy`. The local readout still lives at `north.clinic.energy`. A host wire enters the clinic without first leaving it. This tells you where the stock is owned. Check the path phases before calling it feedback. Narrowing Scope to `north` leaves the battery outside. Unknown route checks stay unknown until the owner is included.

## Reuse an interface

| Rule | Requirement |
| --- | --- |
| `inside` | At least one local path. |
| `through` | At least one path using the surrounding system. |
| `either` | At least one path of either kind. |
| `neither` | Neither kind exists. |
| `no-return` | No path uses the surrounding system, including a path from a redirected endpoint. |
| `same` | The effective bindings are identical. |
| `separate` | The effective bindings differ. |

Rules are conjunctive and apply to every in-scope occurrence of the same definition. A failure is conclusive even on a partial page. A partial pass leaves the family unverified. Check every page. An unreadable physical endpoint prevents a route verdict but can still be compared by address.

**Save rules** writes `fabric1.port-rules.v1`. **Load** checks all port IDs, kinds and units, including unused ports. Display names and row order can change. The file carries the choice of link direction. An explicit change of direction in the editor recalculates the rules. When using a saved contract over MCP, respect its recorded direction.

**Save review** writes `fabric1.port-review.v1`. It includes the source revision, scope, direction, IDs, bindings, matrix, requirements, copy page, ordered wire ranks, exclusions and a study digest. Load reconstructs the study and compares every field. A digest identifies the content. It does not establish who approved it. Both formats carry `external_action_authorized: false`.

## Inspect through MCP

Use the [inspect-ports skill](../../src/skills/inspect-ports/SKILL.md) with `systems:read` and only the `inspect_assembly` tool. Start with the summary.

```json
{"source":"water","view":"structure","limit":4,"structure":{"ports":{"focus":"delivery","fromPort":"depth","toPort":"stored","rules":[{"from":"depth","to":"stored","expect":"no-return"}]}}}
```

- An omitted top-level `path` means the whole system. An empty `ports.focus` selects the root interface. Component paths are absolute. Port names are local. Omitting direction selects influence.
- Pin `structure.expected` to the returned source and `structure.expectedStudy` to the returned study. Set `structure.section` to `exceptions`, `copies`, `checks`, `bindings`, `levels`, `pairs`, `inside`, `outside`, `local-cut`, `host-cut` or `contract`. Use top-level `offset` from `next` for another detail page. An outside section lists the host path. The relation `outside` means a binding is out of scope.
- For `nextCopy`, set `ports.first`, keep the source pin and get a new summary without the study pin. The selected copy can be outside that page. Use `focusStatus` for it and `pageStatus` for the page. Get a new study after any change to the question.
- Pass the returned contract as `structure.contract` on a compatible interface. Omit inline rules. The agent can store this independently of any one revision.

## What is verified

The compiler resolves nested port forwarding. Material ports on joined stocks use the ultimate owner. Signal readouts retain local bindings and explicit owner wires. Each edge is labeled by the smallest enclosing ancestor that contains both endpoints. A bucket search keeps separate local and host states for each quantity. It minimizes the largest label along a nonempty walk. A separate breadth-first search then finds a shortest witness at that width.

For absence or nearest-host evidence, the checker verifies a closed set of states. It must include every legal first step and every successor of an included state. The requested destination in the relevant layer must be absent. For a host path at level k, the exclusion applies through k minus one. A missing path is checked through the whole selected scope. Wire ranks and state IDs only have meaning within this revision and selection.

The method follows the composition question in [Master, *The Open Algebraic Path Problem*, section 4](https://arxiv.org/abs/2005.06682). Paths may cross the interface repeatedly. The checker uses the expanded installed graph, so it need not assume a single pass through each component.

- Use `lean -DwarningAsError=true kernels/structure/PortContext.lean` with Lean 4.37.1 for the relation between the two layers and the maximum edge label, exclusion by closure and nearest-host minimality. The proofs assume the supplied graph and labels.
- Run `python3 scripts/verify-ports.py` with NetworkX 3, Node 22+ and npm dependencies. The independent calculation uses ordinary directed distances on each induced subgraph and factors a walk at an external wire. It checks both directions, each binding, the shortest witnesses and nearest scopes.
- Unit tests include random multigraphs, page boundaries, altered evidence and stale source pins. Browser tests cover the examples, download verification, keyboard operation and narrow screens.

The current limits are 128 public ports, 64 requirements and up to 32 copies per page. The matrix uses windows of 12 rows and 10 columns. Search work and imports are bounded. Use the simulator, timing and stability analyses to assess behavior. A connection alone says nothing about gain, delay, sign, physical safety or authorization.
