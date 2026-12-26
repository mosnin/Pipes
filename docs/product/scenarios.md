# Scenarios for coupled systems

Use [a pump with two water level thresholds](https://docs.admetos.si/pipes/lab#/studio?example=water&view=scenarios), [an unsafe thermal restart](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=scenarios) or [a current limiter](https://docs.admetos.si/pipes/lab#/studio?example=regulated&view=scenarios). These are synthetic systems and deliberately imperfect controllers. The preview runs locally in the browser. It cannot issue operating commands to equipment or external services.

The [assembly](../../src/domain/studio/assemble.ts) resolves repeated definitions, ports and machine paths once. A [scenario](../../src/domain/studio/scenario.ts) turns discrete transitions into held values for the numerical solver. In turn, measurements from the evolving system can trigger an event. Each test starts from the declared initial states and stock values. The continuous baseline remains available for comparison.

```mermaid
flowchart LR
    Sense[Read sensor values] --> Decide[Check scheduled and conditional commands]
    Decide --> Mode[Move all participants in a joint action]
    Mode --> Record[Check forbidden combinations]
    Record -->|More commands at this sample| Decide
    Record --> Set[Resolve active parameter overrides]
    Set --> Step[Integrate the next interval]
    Step --> Sense
    Decide -->|No command fires| Set
```

## Clock and ordering

1. Initial modes determine the initial parameter overrides. The simulator initializes stocks and delay lines, then checks the commands scheduled at the start. No time elapses between simultaneous commands.
2. Absolute and relative deadlines are rounded up to the next sample. A relative deadline is measured from the first firing of the named event by default. Enable `after.each` to react to each eligible firing. Multiple firings in the same control tick share a single follow-up for that command. Earlier declarations must provide the anchor. A blocked attempt cannot anchor a delay.
3. Sensors read a common snapshot before any command at a sample. A threshold can be a number in the measured unit or an adjustable parameter of the same dimension. A sensor checks an inclusive comparison inside its observation window. It waits for the right source mode. A repeating sensor rearms after the comparison becomes false.
4. Commands execute in declaration order within a sample. Source modes, joint guards and interlocks see the state left by prior commands. A joint transition commits all participants as a single change. A missing source or unmet guard is unavailable. An explicit interlock blocks a controllable action. Only the first violation of each safety rule is retained, including the initial state and intermediate states within a sample.
5. Each state can set one or more free numerical parameters. One machine owns a parameter per scenario. When an override ends, the current design or operating value returns. Capacity reservations stay fixed. Settings are held across every Euler or RK4 stage. The displayed values use the mode after all commands at the sample. The last sample includes events but has no further integration.
6. Select an event to see the state immediately after it. Use the time slider to see the final state for that sample. A commanded action expected to fire or block must be attempted at least once and meet its expectation on every attempt. Observation alone creates no success criterion.

The optional scenario `period` must be an integral number of solver steps and divide the horizon. With a period, only control ticks process commands and sample sensors. Between ticks, stocks continue to evolve under the current mode. Halving the solver step preserves the control clock. If period is omitted a controller observes every solver step, so refinement also doubles observation frequency.

Set the book's `sampledForcing` flag to hold the time argument for step and pulse gates at the start of each integration interval. This prevents the fourth stage of RK4 from partially applying a jump on the following boundary. Align discontinuities with the solver grid. In the studio use Behavior. An agent can use `patch.timing` with the same flag and optional dt, start, stop, method and seed. The [standby study](study-history.md) uses both controls.

This is a **sampled hybrid model**. No interpolation locates a crossing between samples. A short pulse can vanish or change the order of two events. Step-size checks provide numerical evidence at two resolutions. They do not prove convergence or safety for all possible trajectories. The [finite checker](state-machines.md) considers the event model separately, including event sequences a given controller script may never generate.

## Build and challenge a design

Use the [agent procedure](../../src/skills/simulate-events/SKILL.md). For a saved version, supply the following experiment specification to `run_experiment` with a workspace grant.

```json
{
  "exercise": "cutout",
  "axes": [
    {
      "path": "motor.limiter.ceiling",
      "values": [
        42,
        44,
        46,
        48,
        50
      ]
    }
  ],
  "objective": {
    "reading": 10,
    "direction": "min"
  },
  "validation": [
    {
      "shaft.load": 2.9
    },
    {
      "motor.armature.r": 0.6
    },
    {
      "shaft.load": 3.1,
      "motor.armature.r": 0.665
    }
  ]
}
```

The selected design has a 42 A reference and a 0.64 Ω resistance estimate. Its ideal converter limits applied positive voltage using back EMF. The signal acts as a voltage ceiling. An incorrect resistance estimate, a changing load, thermal timing, negative current, unmodeled conversion losses or controller delays can invalidate the result. The forced fault removes the supply command from 1.175 s to reset at 7.75 s and attempts a restart at 8.25 s. Zero command represents electrical braking. The scenario with a real sensor in the *model* observes 315 K and waits for a return to 313 K. It is a separate test.

The [experiment engine](../../src/domain/studio/study.ts) ranks designs on design cases alone. It compares the baseline and selected model on disjoint held-out conditions. A coupled confirmation requires complete numerical checks, all applicable resource declarations, safe stock values, a successful state search with its rules and no deadlock, expected commands, an identical sequence of command indices and outcomes at half step, timing within tolerance and numerical drift within tolerance. The baseline must be improved and no held-out case can rank worse than the original. Single runs never carry this confirmation.

Run `node scripts/verify-scenarios.mjs` to reproduce the [screening record](review/scenarios.json). The script checks the unsafe restart, the proposed interlock, operation of the pump, the design selection and a separate 240-run challenge. The grid varies load and winding resistance for both references, using two fault scripts and two integration steps. Counts of failed criteria overlap. The stress cases explore limits. They were not used as additional validation evidence in the original selection.

## Limits, authorization and telemetry

- Per assembly, up to 24 scenarios. A scenario accepts up to 128 commands and 256 overrides. At most 2,048 attempts and eight million charged checks are allowed per run. A study holds at most 12,000 attempted events in total. Solver work, retained data and workspace limits also apply.
- Workspaces expose the studio profile through MCP. A grant scoped to a single workflow cannot use the workspace library. Reads need `systems:read`. Saving versions or recording server experiments additionally requires write access. The experiment ID includes the engine, immutable version, request and workspace.
- `inspect_experiment` omits long histories from case pages. Request `view: "events"` with the study ID and case index. Use limit and offset. An index is local to one study. Returned tuples hold the command number, result and simulation time.
- The [MLflow connector](../../connectors/mlflow/README.md) accepts numeric evidence. Names remain in the private index. A downloaded event log includes the full scenario and cannot serve as the numeric export. Browser downloads never configure or contact a tracker.
- Distinguish a completed experiment from a successful design. The activity stream records completion and counts. The stored study preserves the selection, individual misses and control checks. Approval to run operational work is independent.

## What the additional challenge found

| Reference | Trigger | Cases passing all checks at both steps | Highest positive current | Failed criteria |
| --- | --- | ---: | ---: | --- |
| 48 A | Forced trip | 15 / 30 | 57.96 A | 5 overcurrent, 10 tracking |
| 42 A | Forced trip | 20 / 30 | 50.72 A | 10 tracking |
| 48 A | Temperature | 0 / 30 | 57.96 A | 30 tracking, 24 final speed, 18 commands or state, 5 overcurrent, 4 timing or order, 4 numerical drift |
| 42 A | Temperature | 0 / 30 | 50.72 A | 30 tracking, 29 final speed, 20 commands or state, 7 timing or order, 6 numerical drift |

These counts describe a deliberately chosen test grid. They do not estimate real-world reliability. A required sensor event can remain absent if the fault never occurs. Distinguish that condition from an unsafe restart. The tracking criterion includes part of the period when the power stage may be inhibited. Before relaxing a target, decide whether keeping service available through that outage is a system requirement. A higher gain cannot provide power when the power stage is open.
