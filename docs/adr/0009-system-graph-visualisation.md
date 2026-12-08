# ADR 0009: Visualising the system graph

Status: proposed (2026-12-08). Part of ADR 0005. Design contract:
[docs/DESIGN.md](../DESIGN.md) and [anti-slop.md](../../anti-slop.md).

## Context

A system graph has depth (recursion), time (behaviour), feedback (loops),
quantity (flows) and judgement (evals). A single canvas cannot show all of
them, and decorative visuals (fractals for their own sake, gradients, glow)
are banned by anti-slop rules 1, 5 and 8. Every view must carry information,
and must work at 375px and 1440px in light and dark.

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **Semantic zoom across recursion levels.** The canvas shows the level-k view (spec R3): nodes deeper than k collapse to their boundary, showing their ports, their dominant loop label and their eval status. Opening a node goes one level deeper on the same canvas; the breadcrumb shows the path. A node's details are its own page at its own address, never a side drawer (anti-slop rule 21). | Depth is navigated, not crammed; every level is consistent with the one above (law L4). |
| 2 | **Causal loop diagrams** draw link polarity as `+` and `−` beside each arrowhead and loops as `R1`, `B2` in the loop's centre, in neutral text. The dominant loop over the selected time window is drawn at full weight and the others at reduced weight. Colour never carries polarity alone. | DESIGN.md: never colour text to show state when a label can. |
| 3 | **Behaviour-over-time graphs** for every stock and metric, with bands for dominance phases (spec 5.1) and, for evals, the interval or confidence sequence drawn as a band, always. | A number without its uncertainty invites the wrong decision. |
| 4 | **Phase portraits** (one stock against another) for two-stock systems and for any pair a person picks, with the trajectory and its direction. | Oscillation and overshoot are visible at a glance in phase space. |
| 5 | **Flow Sankeys** for material flows over a window, with the conservation residual shown when it is not zero. | Where the material goes, and whether the books balance. |
| 6 | **Nested-boundary maps** (circle packing by containment) for the whole recursion at once, sized by a chosen measure (cost, volume). | The fastest overview of where activity sits in a deep graph. |
| 7 | **Phyllotaxis discs** only for large ordered sets of one kind (the runs of a loop, the variants of an evolutionary archive): item n at angle n × 137.508° and radius proportional to √n, coloured by outcome with the status tokens. | Equal area per item, order readable as distance; it encodes information, so it is not decoration. |
| 8 | **No fractal, L-system or shader art on working surfaces.** Shaders stay on the named art surfaces in DESIGN.md. | Anti-slop rules 5 and 8. |
| 9 | **Colour follows DESIGN.md**: green (`floor`) live or passing, orange (`queued`) needs a person, red (`destructive`) failing or rolled back, violet (`agent`) for agent-proposed variants and suggestions, blue (`accent`) for selection. Suggested edges are dashed hairlines with a label, never solid. Exploratory analyses carry a text label "Exploratory". | One accent; state by label and shape, never colour alone. |
| 10 | **Phones** get the level view as a list (node, its ports, its status) with the canvas available but not required; charts reflow to full width. | A canvas at 375px is a poor primary surface. |

## Consequences

- Visualisation slices S14 and S15, each with screenshots at 375px and 1440px
  in light and dark, linked in the pull request.
- Charts use `tabular` numbers and Geist Mono for ids and versions.
- Every chart has a text summary for screen readers (the dominant loop, the
  current estimate and its interval).

## Rejected

- **3D graph views.** Occlusion hides structure; no information gained.
- **Animated flow particles on edges.** Motion without meaning; DESIGN.md keeps
  motion for state changes.
- **Fractal-dimension heat maps.** Descriptive at best (research dossier §7.6);
  not worth a surface.
