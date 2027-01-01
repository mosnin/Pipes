# Trace a nested system

[Open the drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=structure) · [Follow one winding](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=structure&shape=rings&depth=1&part=cooling.pack.coil.temperature) · [Agent skill](../../src/skills/inspect-structure/SKILL.md)

**Structure** answers where something is installed, which parts it contains, and what crosses the boundary. A single definition can appear in many places. Each installation gets its own address. A shared quantity can have several addresses that refer back to the owner. Check the owner in the inspector before treating a reading as independent.

## Follow a measurement

1. Choose **Layers** for a top-down hierarchy. Choose **Rings** to follow the same hierarchy from the outside toward the center. Both diagrams order parts the same way. Width and angle count terminal parts. An empty system occupies one position. Use simulation and checks to judge performance.
2. Reduce depth to one. In the electric drivetrain there are 12 installed systems including the root, 69 quantities and 80 wires. The six top-level systems exchange eight wires. The remaining 72 stay inside those systems. A line can represent multiple wires between the same directed pair.
3. Search for `cooling.pack.coil.temperature`. The selected path opens through **Cooling circuit → Thermal assembly → Winding**. Other branches stay folded. This view has 22 visible endpoints, 27 wires between them and 53 folded wires. The original model still runs in full.
4. Choose **In** or **Out**. Three connections enter this temperature calculation and two leave it. Open one to see the resolved endpoints. Select a diagram line to list its wires. Use **On map** to continue in the editor.
5. Move the simulation cursor. The supplied example uses 1,201 samples. Winding temperature starts at 298 K and ends at about 317.94 K after 30 seconds. **Reuse** offers `cooling.pack.shell.temperature`. The housing uses the same definition with different surroundings. Compare both at one time. These readings come from a synthetic model.
6. Select **Thermal assembly** in the path, then **Open system**. Twenty terminal parts occupy the view. There are 21 internal wires, two entering and two leaving. The outside endpoints are still available in the inspector. Following one returns to the full assembly.

On a small screen use **Details** and **Diagram** to move between the two panes. On a keyboard, Tab into the connections or parts. Left and Right move in traversal order. Up goes to a part's parent and Down goes to its first visible child. Home and End jump to either end. Press Enter or Space to inspect. Search provides access to very small sectors. Zoom centers the current selection.

## Read the links

| Meaning | How a wire is directed |
| --- | --- |
| Wiring | Uses resolved endpoints, including material movement, inferred dependencies and shared references. |
| Influence | Follows potential dependencies. A withdrawal points toward the stock it reduces. Material connections at environmental endpoints drop out. A separate equation that reads the stock can create an opposite link. |

The example has 75 possible influence wires. An initial dependency may matter only at initialization. Structural reachability cannot establish magnitude, activation, stability, independence or feasibility. Running the system and varying inputs is a separate check.

The compiler assigns each occurrence a preorder interval and each leaf one slot. Every boundary owns one contiguous range of slots. Selecting a deeper part opens its ancestors without changing any slot. For each internal wire, project both resolved addresses onto the nearest displayed endpoints. Equal endpoints add one to **folded**. Otherwise keep the original wire under the directed pair. **Drawn + folded = internal** at every depth. Crossing counters continue to use actual addresses even when one endpoint is outside the view. Apparent paths through a folded system can join unrelated inputs and outputs. Trace the individual wires before inferring a route.

## Agent access

Use `inspect_assembly` with `systems:read`. The public example uses `source` set to `drive`. For a private system pass an authorized revision. Supply an optional absolute system boundary in `path` and an absolute address in `structure.focus`.

```json
{
  "source": "drive",
  "view": "structure",
  "structure": {
    "depth": 1,
    "focus": "cooling.pack.coil.temperature",
    "direction": "wiring"
  }
}
```

Retain the returned `source` digest as `structure.expected` on subsequent calls. Keep the top-level source, path, focus, depth and direction fixed. Repeat the summary after a revision change. A compact summary needs no model equations or series.

| Question | Value of `structure.section` |
| --- | --- |
| How large is this system and what crosses the selected boundary? | `summary` |
| What contains this part? | `ancestors` |
| What does it contain? | `children` |
| Which installed parts have the same definition and local ID? | `occurrences` across the assembly |
| Which original wires cross or stay inside the selection? | `incoming`, `outgoing`, `inside` |
| Which parts and pairs are displayed? | `display` and `links` |
| Which original wires does one line represent? | `wires`, with `structure.link` set to a link ID |

Copy `next` into the top-level `offset` until absent. Limit results with `limit`. The server can end a page early to bound bytes. IDs and wire ranks are local to this revision and layout. Intervals start at zero within the selected boundary and exclude the upper endpoint. The display includes its root. The root is represented by the whole diagram in the browser. Entries under `occurrences` use full-assembly coordinates.

## Reproduce a view

**Save view** writes `fabric1.structure.v1` JSON with the model digest, scope, focus, depth, direction, numeric hierarchy, grouped wire ranks and counts. **Load view** checks the size, selects the same source revision, recomputes all entries and links, and requires canonical equality. Keep the source model separately. Screen layout, zoom, time cursor and transient filters remain local. The file is a view of a known model. It grants no access and cannot authorize a change. Treat identifiers and relationships as sensitive.

To check whether folded lines actually connect, rehearse a paired failure or find the smallest separating set, see [Route separation](separation.md). To control exactly how many points fit on the editable map or export Mermaid, see [Map levels](map-levels.md). To check a deployment, see [Installation coverage](installation-coverage.md).

## Verification and design references

Run `python3 scripts/verify-structure.py` after installing checkout dependencies. It independently rebuilds containment from part declarations, resolves directed counts from assembled endpoints, and compares the group membership for each system at four depths plus a pinned deep part. The 36 built-in models produced 3,400 views in the two directions. `tests/unit/structure.test.ts` also covers repeated installations, mutations, pagination and a 511-system hierarchy. `tests/e2e/structure.spec.ts` checks both shapes, simulated readings, keyboard controls, file rejection and the return to the editor.

- [Woodburn, Yang and Marriott, Interactive Visualisation of Hierarchical Quantitative Data](https://arxiv.org/abs/1908.01277) informed the default layered view. Their small controlled study compared several hierarchy views. It did not evaluate this interface.
- [Holten, Hierarchical Edge Bundles](https://doi.org/10.1109/TVCG.2006.147) informed the inward routing. This implementation bends each endpoint toward the center of its local parent and keeps the exact wire list.
- [Kruskal and Landwehr, Icicle Plots](https://doi.org/10.1080/00031305.1983.10482733) describes reading a hierarchy in aligned intervals.
