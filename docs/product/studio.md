# System studio

[Public sample](https://docs.admetos.si/pipes/lab) · [Components](https://docs.admetos.si/pipes/components) · [Experiment procedure](https://docs.admetos.si/pipes/experiments)

A designer can ask how a cooling system affects motor current, how a new review policy affects a support queue or how many independent teams can share a budget. All three questions need a boundary, a model of state and observations. The unit of reuse is a named system with a public interface. A particular execution of a workflow can supply evidence for a model.

[Joint design](joint-design.md) compares reusable subsystems and adjustable controls in the same experiment. [Move a suspended load](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=architecture), compare 27 configurations, test the frozen choice on reserved loads and inspect which limits fail when removing each change.

[Material origins](material-origins.md) uses the stores and transfers recorded by Balance. Select one or more inputs and exits over independent time windows. View the possible contribution range, limiting routes and two complete assignments. Export the allocation and cuts for offline checking.

[Shared stocks](shared-stocks.md) bind compatible inlets and outlets across children. The owning store carries the initial quantity. The diagram distinguishes active, shared and idle stores. Compare distributions at two resolutions and review each missed requirement before changing a draft.

[Material balance](material-balance.md) groups installed systems over one time interval, checks hidden transport inventory and follows transfers through public ports.

## Structure

```mermaid
flowchart LR
  User[Person] --> Studio[System studio]
  Agent[Agent] --> MCP[Scoped MCP tools]
  Studio --> Assembly[Versioned assembly]
  MCP --> Assembly
  Assembly --> Library[Workspace versions]
  Assembly --> Ports[Resolve ports and instance settings]
  Ports --> Simulation[Integrate stocks and delays]
  Ports --> Capacity[Check resource reservations]
  Simulation --> Evidence[Measurements and failures]
  Capacity --> Evidence
  Evidence --> Trials[Compare and replay designs]
  Trials --> Library
  Trials --> Tracker[Optional MLflow export]
  Library --> Outbox[Admetos event journal]
  Trials --> Outbox
```

| Object | What it owns | What changes independently |
| --- | --- | --- |
| System version | Complete definition closure, time base, integration method, seed, shared limits | A new version can name a predecessor |
| Definition | Parts, links, public ports, checks, reservations, saved layout | A local edit can copy the affected path |
| Instance | Reference to one definition, display label and settings | State, incoming signals and computed behavior |
| Connection | Typed endpoints, direction, polarity, optional delay | A measurement or dependency can exist without an actuator |
| Measurement | Relative path, observation window, aggregation, optional limits | Each occurrence evaluates its own checks |
| Experiment | Frozen input version, conditions, ranking objective, candidates and trial results | A derived version requires a separate save |

A definition cannot contain itself. Feedback across its instances is allowed. An input can use one driving signal or an instance override. A child can re-export an internal port to the next boundary. References in equations produce implicit dependencies. The solver reads through resolved paths. A material withdrawal affects its source stock with negative sign even if the equation never reads that stock.

**Example.** Two thermal masses share a definition inside `cooling.pack`. Changing a default affects both unless overridden. Editing one occurrence independently copies the path. Saving that occurrence copies inherited parameter overrides and excludes unrelated components. Its unconnected ports use their own defaults. Inserting into a different system uses the new parent clock and requires the same time unit.

## Evidence

[System reliability](reliability.md) links failure outcomes across mounted systems. Compare single points, common causes, thresholds and costed safeguards on a defined mission. Use behavior and state scenarios separately to check timing and recovery.

The time grid drives Euler or RK4. Stock balance uses signed transfers accumulated at solver stages, including actual delivery after a delay. Window means and integrals use trapezoids over sampled points. They answer different questions. Schematic, matrix, impact paths, feedback cycles and time series all refer to the same assembly. Loop search reports truncation. Correlation or a graph path alone cannot establish a causal effect.

| Reproducible case | Reference result | What to investigate |
| --- | --- | --- |
| Tank with initial level 2 and inflow 12 per day | 362 after 30 days, mean level 92 from days 5 to 10 | Mass balance, time grid and units |
| Electric drive at 30 seconds | About 1,719 rpm and peak current 64 A against a 56 A target | Filter response, thermal feedback and higher load |
| Research program | 15 review slots of 14 at baseline | Compare six, seven and eight slots for data review, then test independent arrival rates |
| Water network | Five system occurrences and three identified feedback cycles | Delivery, storage and shortage under a disturbance |
| Service company | Sales, support, cash and customer retention interact | A local throughput improvement can move the bottleneck |

The [Pion kernel and Lean proof](../../kernels/resource/README.md) cover the stated integer reservation rule. The [MLflow importer](../../connectors/mlflow/README.md) records synthetic numeric evidence locally by default. An externally imported study carries a reported verdict. Recompute it against its version in the workspace before deciding.

## Interfaces

| Request | Result |
| --- | --- |
| GET /api/studio | Recent version summaries in the active workspace |
| GET /api/studio?id=… | One portable version or a tenant-specific assembly reference |
| POST /api/studio with book and optional parent | Save an immutable version |
| POST /api/studio with release and spec | Compute or reuse a server-side experiment |
| GET /api/studio?history=… | Recent studies, optionally narrowed to a version |
| GET /api/studio?study=… | Frozen experiment and results |
| /api/mcp?profile=studio | Focused discovery for system models and experiments |

Use the [modeling skill](../../src/skills/model-a-system/SKILL.md) and [study skill](../../src/skills/verify-a-design/SKILL.md) for agent calls. The HTTP library uses the current signed session. MCP enforces workspace capability and role checks. Tokens limited to one workflow cannot use these workspace-wide tools. Shared files are checked for credential-like text. Avoid sensitive identifiers and never enter provider credentials. The installed event bus receives tenant-bound references and counts, without titles from the model, formulas or trial inputs.

[State machines](state-machines.md) model simultaneous and interleaved events. Use the [state checking skill](../../src/skills/check-system-states/SKILL.md) to inspect the evidence from another agent.

## Change a subsystem implementation

Under Checks, open Architecture to define an implementation library. Each assignment can replace a whole nested branch while preserving its interface. The [water network study](architectures.md) compares 54 affordable plans and reserves a higher demand to test the selected plan. Use the design table to review alternatives. A frontier position alone carries no validation result.

## Evaluation protocol

[Paired design checks](design-validation.md) repeat every design and its held-out comparator. The half-step comparison is mandatory in this mode. Failed pairs take priority before the ordinary ranking. A third-step diagnostic can investigate a disagreement without modifying the experiment.

Hold out distinct cases before ranking. Do not optimize on a holdout and then reuse it as independent evidence. First minimize errors, the worst and total number of violations, and normalized losses. Optimize the worst case of an explicit objective next. Prefer the smaller normalized perturbation on a tie. Keep the unchanged baseline in contention. Confirmation requires held-out performance no worse than baseline on each reserved case and successful half-step replay within the chosen relative tolerance. Missing resource declarations, negative constrained stocks and failed simulations remain visible.

Solver feedback, structural search and workspace storage have separate limits. See [the format](../../src/domain/studio/format.ts) and [study implementation](../../src/domain/studio/study.ts). Simulation cannot approve a release, send a customer message, control a machine or demonstrate compliance.

## Engineering references

- [Pion](https://github.com/AFK-surf/pion/tree/6003cd5c47db016a2a15e57ce55b0a2f296c7d0f) and [Aeneas](https://github.com/AeneasVerif/aeneas/tree/1dc8ad31b1b062a77c50e29144a6c7bba955fa09) provide the extraction and proof libraries.
- [MLflow 3.19.0](https://github.com/mlflow/mlflow/tree/v3.19.0) supplies experiments, runs, tracking, traces and assessments. Fabric1 ranks its own designs and retains failing cases.
- The [pstack mirror](https://github.com/backnotprop/pstack/tree/8b6f0a1f7f2bb11009816b76701f03ed5ebb56c7) informed the separation of benchmark design from confirmation, blast radius analysis and explicit proof boundaries. These operations run in Fabric1 without installing a third-party skill pack.
