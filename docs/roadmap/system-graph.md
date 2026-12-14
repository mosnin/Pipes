# System graph: build roadmap

Status: plan, 2026-12-08. Each slice is small enough for one agent, testable
on its own, and lands as one pull request. Formal references are to
[docs/specs/system-graph-math.md](../specs/system-graph-math.md) ("spec") and
[docs/specs/system-graph-admetos.md](../specs/system-graph-admetos.md)
("admetos spec"). Decisions: ADR 0004 to ADR 0009.

## Rules for every slice

- **Pure domain first.** Engine code lives in `src/domain/<area>/`, takes the
  clock and randomness as inputs, and has no I/O. Services, routes, Convex and
  UI come after, in the same slice only when the slice says so.
- **Property tests** with fast-check (pinned at 4.11.0 by slice 1), seed
  `20261208`, `numRuns` at least 200 unless a slice says otherwise, for every
  law and invariant the slice names. A failing property prints its seed and
  path so it reproduces.
- **Statistical tests** (coverage, error rates) run seeded simulations with
  the tolerances the spec states, and are tagged so they can run in a nightly
  job if they exceed 10 seconds.
- **Verification**: `npm run typecheck`, `npm run lint`, `npm test` pass; for
  UI slices, the e2e walkthrough plus screenshots at 375px and 1440px in light
  and dark, linked in the pull request, checked against anti-slop.md and
  docs/DESIGN.md.
- **Docs in the same change**: each slice updates the spec's module and test
  names if they moved, and docs/mcp.md, docs/admetos.md and the manifest when it
  adds tools or events.
- **No speculative feature** ships without the label "Exploratory" in the
  interface and in its MCP tool description.

## Dependency order

```
S1 dynamics engine (in progress)
 └─ S2 open systems and composition
     ├─ S3 recursion and the graph store
     │   ├─ S4 trace model and ingest ── S5 operations from traces
     │   │                             └─ S11 causal discovery
     │   ├─ S13 org-wide graph from manifests
     │   └─ S16 VSM and variety lints
     ├─ S6 evals and statistics ── S7 loop kinds and loop evals
     │                          └─ S9 improvement operator ── S10 Admetos integration
     ├─ S8 stability and coupling
     ├─ S12 scaling and growth
     └─ S17 Koopman modes (exploratory)
S18 plan levels (after S3, S6, S7; Operate mapping after S10)
S14 visualisation one (after S3, S8)
S15 visualisation two (after S5, S6, S12)
```

S6, S8 and S12 depend only on S1 and S2 and can run in parallel. S18 can
start once S3, S6 and S7 are in; its Operate half needs S10.

---

## S1. System dynamics engine (in progress, ADR 0004)

- **Owner:** the agent building ADR 0004. Not re-planned here.
- **Scope:** vocabulary from Ford (2019), stocks, flows, auxiliaries,
  constants, delays (orders 1, 3, pipeline), polarity, loop finding, loop
  scores and dominance, behaviour mode classification, Euler and RK4,
  validation (units, algebraic loops, extreme conditions, sensitivity),
  archetype templates, system nodes with ports, flatten. Stored as document
  kind `system_model`.
- **Files:** `src/domain/dynamics/`.
- **What later slices rely on:** a model's stocks, its step function, its
  system node ports, `findLoops`, `loopPolarity`, `loopDominance`, `flatten`,
  `validate`.

## S2. Open systems and composition

- **Scope:** port types (kind, unit dimension vector, schema) and the typing
  rules P1 and P2; the `System` type (Moore machine) and an adapter from S1
  models; wiring diagrams; `compose`; substitution of a diagram into a box;
  shared-stock composition of S1 models. Spec sections 1 to 3.
- **Status:** built (2026-12-08).
- **Files:** `src/domain/systemgraph/ports.ts`, `system.ts`, `wiring.ts`,
  `compose.ts`, `from_dynamics.ts`, `shared_stock.ts`, `index.ts`;
  `tests/unit/systemgraph-ports.test.ts`, `systemgraph-laws.test.ts`,
  `systemgraph-shared-stock.test.ts`; generators in
  `tests/support/systemgraph-arbitraries.ts` (random finite state Moore
  machines, random legal diagrams, random S1 models).
- **Tests:** properties L1 identity, L2 associativity, L3 equivariance, L4
  nested equals flattened (200 input sequences of length 50 per case), L5
  typing preserved, L6 material conservation, L7 shared-stock equations add;
  unit tests that illegal wires are refused with the rule named; the S1
  adapter round-trips (simulating an S1 model directly and through the adapter
  gives the same trajectory).
- **Verification:** typecheck, lint, tests. No UI.
- **Screenshots:** none.

## S3. Recursion and the system graph store

- **Scope:** system nodes with primitive behaviour or expansion; templates
  with a decreasing depth argument; expand, flatten, level-k view; the
  `system_version` document with content hash (as `loop_version`); a service
  that loads, edits drafts and publishes versions; read routes for a system's
  graph at a level. Spec section 4.
- **Status:** built (2026-12-08). The production build is owed: it waits for
  more than 5 GB of free memory.
- **Files:** `src/domain/systemgraph/recursion.ts`, `templates.ts`,
  `levels.ts`, `version.ts`, `normalize.ts`;
  `src/domain/services/system_graph.ts` (wired as `systemGraphs` in
  `src/domain/workflow/index.ts`);
  `src/app/api/systems/[systemId]/graph/route.ts`;
  `tests/unit/systemgraph-recursion.test.ts`, `systemgraph-version.test.ts`;
  an L-system generator in `tests/support/lsystem.ts`.
- **Tests:** R1 acyclic expansion (random insertions that would cycle are
  refused, all others accepted); R2 flatten after expand equals flatten; R3
  level views partition primitives; R4 performance (depth 12, 10,000
  primitives, flatten under 1 second); version id equals hash of canonical
  content and is stable under key reordering (property); S1's `flatten`
  agrees with the general flatten on every S1 model generated.
- **Verification:** typecheck, lint, tests; object access test that another
  workspace's system id answers not found.
- **Screenshots:** none.

## S4. Trace model and ingest

- **Scope:** ADR 0006 decisions 1 to 5, 7, 8: observation and trace types,
  the ten observation types, binding attributes, idempotent ingest from the run
  journal and OTLP JSON, a Langfuse export adapter, the aggregated observed
  graph and its comparison with the designed graph, bus lineage edges.
- **Status:** built (2026-12-08). The production build is owed: it waits for
  more than 5 GB of free memory. Retention by workspace setting followed as
  its own change: `src/domain/observability/retention.ts`, the
  `observationRetentionDays` trust setting (default 30 days, 1 to 400), a
  sweep in `src/app/api/cron/observations/route.ts` and before every ingest,
  test `observability-retention.test.ts`. The cap of 50,000 observations per
  system stays as a hard ceiling. Daily rollups followed next:
  `src/domain/observability/rollup.ts`, one `observation_rollup` document per
  system and UTC day holding the counts and the sums behind the S5 figures,
  written before the sweep deletes the rows; test
  `observability-rollup.test.ts` (a view over raw rows equals the view over
  rollups plus the remainder, through repeated and interrupted sweeps).
- **Files:** `src/domain/observability/trace.ts`, `ingest.ts`,
  `aggregate.ts`, `compare.ts`, `index.ts`, `sources/journal.ts`,
  `sources/otlp.ts`, `sources/langfuse.ts`;
  `src/domain/services/observability.ts` (wired as `observability` in
  `src/domain/workflow/index.ts`); `src/app/api/observations/route.ts`;
  `tests/unit/observability-trace.test.ts`, `observability-sources.test.ts`,
  `observability-store.test.ts`; generators in
  `tests/support/observability-arbitraries.ts`; OTLP and Langfuse fixtures
  with invented ids only in `tests/support/observability-fixtures.ts`.
- **Tests:** properties: aggregation invariant under permutation of
  observations; ingesting twice equals once; every observation binds to at
  most one node; no payload field survives ingest (a fixture with prompt and
  output text is ingested, and the stored record contains neither); the
  designed-versus-observed diff is symmetric in the sense that swapping the two
  graphs swaps the two reported sets.
- **Verification:** typecheck, lint, tests; a privacy test reading the
  persisted rows.
- **Screenshots:** none.

## S5. Operations from traces

- **Scope:** spec section 10: Little's law with window-edge bounds,
  utilisation, bottleneck, Kingman wait, per node, from S4 aggregates.
- **Status:** built (2026-12-08). The production build is owed: it waits for
  more than 5 GB of free memory. The observed graph from
  `/api/observations` now carries `operations` for its window.
- **Files:** `src/domain/observability/operations.ts` (wired into
  `src/domain/services/observability.ts`);
  `tests/unit/observability-operations.test.ts`.
- **Tests:** property: for random closed windows `L = λW` to `1e-9`; for
  open windows the discrepancy stays within its bound; Kingman equals the
  M/M/1 formula when both coefficients of variation are 1; the bottleneck is
  the argmax of utilisation (property on random networks).
- **Verification:** typecheck, lint, tests.
- **Screenshots:** none.

## S6. Evals and statistics

- **Status:** built (2026-12-08). Two departures from the plan, both in the
  spec: Wilson's coverage is tested as an average over `p` with a bound on
  the worst case, because the exact coverage dips below 1.5 points of nominal
  at some `p`; and a `live` data split names all real traffic, so loop
  measures read as evals without migration. Every statistical test, V3
  included at full size (2,000 runs of 5,000 steps), runs in the default
  suite in under 10 seconds each, so none is nightly. The production build is
  still owed.
- **Scope:** spec 6.1 to 6.4: eval definition type and version hash; loop and
  system eval targets; estimators (Wilson, paired, clustered, quantile,
  bootstrap); proper scores and calibration; mixture SPRT, confidence
  sequences, non-inferiority; LORD. Read existing loop measures as loop evals
  without migration.
- **Files:** `src/domain/evals/definition.ts`, `estimators.ts`, `scoring.ts`,
  `calibration.ts`, `sequential.ts`, `multiplicity.ts`;
  `tests/unit/evals-*.test.ts`.
- **Tests:** V1 boundary invariance (property using S2's L4 to rewire
  insides); V2 propriety of Brier and log (property over `p, q`); Wilson
  coverage; clustered coverage; V3 anytime validity (2,000 null runs of 5,000
  steps, rejection rate at most `α + 0.01`); V4 power regression guard; V5
  LORD false discovery proportion; eval version hash stability.
- **Verification:** typecheck, lint, tests; statistical tests under 10 seconds
  in the default suite, the rest nightly.
- **Screenshots:** none.

## S7. Loop kinds and loop evals

- **Scope:** spec section 5: typed loop catalogue (feedback, agent levels 1
  to 3 and named patterns, learning loops with T1 and T2, OODA and PDCA phase
  machines, evolutionary loops with replicator and Thompson allocation, PID
  template); trace classification of agent loop level and pattern; loop eval
  metrics (gap trend, settling, oscillation, stop reasons).
- **Files:** `src/domain/loops/kinds.ts`, `agent_level.ts`, `evolution.ts`,
  `learning.ts`; PID archetype added to `src/domain/dynamics` templates by
  agreement with S1's owner; `tests/unit/loops-kinds.test.ts`,
  `loops-evolution.test.ts`.
- **Tests:** A1 random policies never exceed `N`; T1 violations refused; T2
  no loop writes its own rule; E1 simplex preserved; E2 mean fitness
  non-decreasing under constant fitness; agent level classification on
  fixture traces; PID with anti-windup settles a first-order plant without
  overshoot past a stated bound.
- **Verification:** typecheck, lint, tests.
- **Screenshots:** none.

## S8. Stability and coupling

- **Scope:** spec 5.1 (eigenvalue elasticity) and section 7 (Jacobian,
  eigenvalues by QR, delay margin, Laplacian and `λ₂`, Kuramoto order
  parameter from loop cadences).
- **Files:** `src/domain/stability/jacobian.ts`, `eigen.ts`,
  `elasticity.ts`, `delay.ts`, `spectral.ts`, `kuramoto.ts`;
  `tests/unit/stability-*.test.ts`.
- **Tests:** eigenvalues of known matrices to `1e-9`; trace and determinant
  identities on random symmetric matrices; elasticities against closed form on
  a two-stock linear model; delay margin: decay for `Kτ ∈ {0.5, 1.0, 1.4}`,
  growth for `{1.65, 2.0}`; Laplacian rows sum to zero, `λ₂ > 0` iff connected
  (property on random graphs); `r = 1` for equal phases, `r < 3/√N` for random
  phases in at least 99% of seeded draws.
- **Verification:** typecheck, lint, tests.
- **Screenshots:** none.

## S9. The improvement operator

- **Scope:** spec 6.5 and 6.6: variant records, change distance and leverage
  tagging, screening, the held-out sequential comparison, the Goodhart guard
  and protected-set mechanism (Thresholdout with a budget), promotion request
  (local: a person with `systems.promote`), canary with confidence sequences
  and automatic rollback, archive; permissions `evals.manage`,
  `improvement.manage`, `systems.promote` (people only, like `loops.manage`);
  audit rows for every step.
- **Files:** `src/domain/improvement/variant.ts`, `distance.ts`,
  `leverage.ts`, `operator.ts`, `guard.ts`, `holdout.ts`, `rollout.ts`;
  `src/domain/permissions` catalogue entries; service and routes;
  `tests/unit/improvement-*.test.ts`.
- **Tests:** D1 no sequence of calls promotes more than `k` per window or a
  change above `δ_max` (property over random call sequences); D2 promotions
  closer than horizon plus delay refused; D3 simulated known-`Q` runs never
  drop more than `ε` in more than `Σ α_t` of runs; D4 every write path checks
  the writable set, and attempts on evals, data, guards, limits and policy are
  refused for agents and for the operator (property over random targets); D5
  rollback restores an approved hash exactly; Thresholdout test against an
  adaptive adversary (spec 6.5); an agent token cannot promote (permissions
  test).
- **Verification:** typecheck, lint, tests; security review of the
  permission entries.
- **Screenshots:** none (UI comes in S15).

## S10. Admetos integration

- **Scope:** admetos spec sections 1 to 5 and 7: manifest objects
  (`system_version`, `eval`, `eval_run`, `variant`, `claim`), events through
  the outbox, claims and verdicts with the contract types, MCP tools with
  effects and `request_promotion` facts, consumption of Govern's approval and
  mandate events, completing a promotion from an executed held call.
- **Files:** `src/lib/admetos/events-contract.ts`, `claims.ts`;
  `src/lib/mcp/tools.ts`; `public/.well-known/admetos-app.json`;
  `tests/unit/admetos-*.test.ts`.
- **Tests:** manifest equals `tools/list`; conformance kit
  `objects.events-name-their-record` and `claims.events-valid` pass; the claim
  grader is never the claimant (property over random claims); no event carries
  content fields (a test that lists allowed data keys per type); a promotion
  whose content hash differs from the approved arguments hash is refused; no
  tool in `tools/list` writes evals, guards or policy.
- **Verification:** typecheck, lint, tests; manifest validated against
  `@admetos/contracts`.
- **Screenshots:** none.

## S11. Causal discovery

- **Scope:** spec section 9: binning to series, detrending, stationarity
  test, Granger, Gaussian transfer entropy, k-nearest-neighbour transfer
  entropy, convergent cross mapping, Benjamini-Hochberg, suggestion records,
  exclusion of edges already observed.
- **Files:** `src/domain/discovery/series.ts`, `granger.ts`,
  `transfer_entropy.ts`, `ccm.ts`, `fdr.ts`, `suggest.ts`;
  `tests/unit/discovery-*.test.ts`.
- **Tests:** on 200 seeded vector autoregressions, false share among
  suggestions at most 0.07 on average and recall at least 0.8 for coefficients
  above 0.3 at `n = 2,000`; transfer entropy never negative; Gaussian transfer
  entropy equals half the log variance ratio to `1e-9`; convergent cross
  mapping skill rises with library length on a coupled logistic map and not on
  independent ones; observed edges are never suggested (property).
- **Verification:** typecheck, lint, tests; suggestion records contain no
  raw series values beyond summary statistics.
- **Screenshots:** none.

## S12. Scaling and growth

- **Scope:** spec section 8: allometric fits with likelihood comparison,
  Clauset-Shalizi-Newman power-law fitting and comparison, growth curve fits
  with AIC, faster-than-exponential detection, percolation robustness.
- **Files:** `src/domain/scaling/allometry.ts`, `powerlaw.ts`, `growth.ts`,
  `superexp.ts`, `percolation.ts`; `tests/unit/scaling-*.test.ts`.
- **Tests:** interval coverage for `β` at least 94%; Pareto recovery within
  0.1; lognormal not "favoured" as power law in more than 10% of runs; growth
  closed forms satisfy their differential equations; Richards at `ν = 1`
  equals logistic; super-exponential closed form against numerical
  integration; percolation on ring and star.
- **Verification:** typecheck, lint, tests; every verdict string includes
  "cannot tell" as a reachable case (a test that reaches it).
- **Screenshots:** none.

## S13. Org-wide graph from manifests

- **Scope:** admetos spec section 6: compute product nodes and wires from
  installed manifests (publishes, subscribes, tools), overlay bus lineage and
  volumes from consumed events (counts only), the level-0 view of a
  workspace.
- **Removed 2026-12-14:** the map, the graph-theory library and their tests below were deleted (ADR 0010 withdrawn); this entry records what was built.
- **Built (ADR 0010, spec [org-graph-theory.md](../specs/org-graph-theory.md)):**
  the graph is built on S3 (apps' insides are their published `SgGraph`s,
  addressed by `system_version` and path) and goes past level 0: people,
  teams, mandates and claims, a graph-theory library and the `/map` page.
- **Files:** `src/domain/orggraph/` (model, sources, systems, fixture,
  analysis, layout, views); `src/domain/graph/` (the algorithms);
  `src/lib/orggraph/source.ts` (composition root); `src/components/orgmap/`
  and `src/app/(app)/map/page.tsx`; `tests/unit/orggraph/org-graph.test.ts`
  and `tests/unit/graph/algorithms.test.ts`.
- **Tests:** wires correspond exactly to publish and subscribe type matches
  (property over random manifest sets); deterministic output order; every
  wire passes P1; volume conserved at every level and the level view equals
  S3's (R3); no data from another workspace; algorithms against brute force.
- **Still to do:** the provider source (manifests from the installed apps and
  counts from the bus); until then provider mode shows an empty map.
- **Verification:** typecheck, lint, tests, build.
- **Screenshots:** every map view at 390px and 1440px, light and dark.

## S14. Visualisation one: the canvas

- **Scope:** ADR 0009 decisions 1, 2, 6, 8, 9, 10: semantic zoom across
  levels in the editor, port display on collapsed nodes, causal loop diagram
  mode with `+` and `−` and R and B labels and dominance weight, nested
  boundary map, the phone list view, system and loop pages at their own
  addresses.
- **Files:** `src/components/systemgraph/*` built from `src/components/ui`,
  `data` and `layouts` primitives; routes under `src/app/(app)/systems/`.
- **Tests:** component tests for level switching and loop labelling; e2e
  walkthrough extended to open a nested system two levels deep and back.
- **Verification:** walkthrough with no console errors; anti-slop review
  (no decorative icons, no side drawers, no colour-only state); accessibility
  (keyboard navigation between levels, text summary of loops).
- **Screenshots:** editor at levels 0, 1 and 2; loop diagram; boundary map;
  phone list view; each at 375px and 1440px, light and dark.

## S15. Visualisation two: behaviour, evals and flows

- **Scope:** ADR 0009 decisions 3, 4, 5, 7: behaviour-over-time with
  dominance bands and eval interval bands, phase portraits, Sankey with
  conservation residual, phyllotaxis run disc, eval and variant pages,
  promotion request and rollback controls for people with permission, the
  "Exploratory" label.
- **Files:** `src/components/systemgraph/charts/*`; eval and variant routes.
- **Tests:** chart data transforms unit-tested; phyllotaxis positions property
  (no two points closer than a bound for `n ≤ 5,000`, angle step equals the
  golden angle); e2e path from a variant to its verdict to promotion by a
  person.
- **Verification:** walkthrough; anti-slop review; contrast checks in dark
  mode on chart labels.
- **Screenshots:** each chart type and the eval, variant and promotion pages
  at 375px and 1440px, light and dark.

## S16. VSM and variety lints (heuristic)

- **Scope:** spec 4.3 and section 11: VSM role field, completeness lint per
  level, the enforced rule that a policy node is never inside what it
  governs, variety estimates with Miller-Madow correction, all labelled
  heuristic.
- **Files:** `src/domain/systemgraph/vsm.ts`, `variety.ts`;
  `tests/unit/systemgraph-vsm.test.ts`.
- **Tests:** enforced rule as a property over random expansions; variety
  inequality on constructed distributions; correction term matches its
  formula.
- **Verification:** typecheck, lint, tests.
- **Screenshots:** none (surfaced as lint messages in S14's editor).

## S17. Koopman modes (exploratory)

- **Scope:** spec 7.4: dynamic mode decomposition on chosen observables from
  S4 series, eigenvalues and modes, labelled exploratory.
- **Files:** `src/domain/stability/koopman.ts`;
  `tests/unit/stability-koopman.test.ts`.
- **Tests:** noiseless data from a known linear system recovers its
  eigenvalues to `1e-8`; the exploratory label is present on every output.
- **Verification:** typecheck, lint, tests.
- **Screenshots:** none.

## S18. Plan levels, cascade and escalation

- **Scope:** spec section 12: plan records (objective, metric, target,
  horizon, children) on system nodes; plan level derived from VSM role
  relative to the parent; cadence rules PC1 and PC2 and the measured `ε̂`
  report; cascade expectations as `measure` checks graded at the level above
  (ADR 0030 claims when an agent cascaded); CUSUM operational-to-tactical
  trigger and confidence-sequence tactical-to-strategic trigger with dead
  bands; reviews as records that only a person (or an agent with the level's
  permission) closes. Operate half: read goals, plan decisions, roadmaps,
  execution plans, projects and milestones, sprints and tasks through
  consumed events and Operate's MCP tools, map them per the table in spec
  12.5, and file escalations as Operate plan questions.
- **Files:** `src/domain/plans/levels.ts`, `cascade.ts`, `cadence.ts`,
  `escalation.ts`; `src/lib/admetos/operate_plans.ts`;
  `tests/unit/plans-levels.test.ts`, `plans-cascade.test.ts`,
  `plans-escalation.test.ts`, `plans-operate.test.ts` with Operate fixtures
  (invented ids).
- **Tests:** PC1 and PC2 refusals; two-level linear model converges where the
  rules hold and eigenvalues agree (section 7.1); PL1 rollup equals children
  (property over random plan trees); PL2 grade unchanged by restructuring
  children with the same outcomes (property); CUSUM false alarm rate and
  detection delay (2,000 seeded runs); persistent-gap trigger never fires
  while the confidence sequence contains the target (property); no re-fire
  inside the dead band (property); the level of a node in one view is
  operational and in its child's view strategic or tactical as its role says
  (relative levels); every Operate record type maps to exactly one level;
  re-linking a goal changes its level only; progress read from fixtures equals
  Operate's derived value.
- **Verification:** typecheck, lint, tests; the Operate mapping reviewed
  against Operate's schema at the commit used.
- **Screenshots:** none in this slice; the plan view (three bands by level,
  each plan with its expectation and grade) is added to S15's scope when S18
  lands.
