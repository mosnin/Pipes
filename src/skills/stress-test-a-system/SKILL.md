---
name: stress-test-a-system
version: 1.0.0
description: Test interacting conditions in a nested system, refine the design on observed misses and check whether coupled feedback decays.
triggers:
  - test joint disturbances that pass individually
  - use counterexamples to refine a design
  - require decaying feedback after a short simulation passes
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Stress test a system

## When to use

Use an installed simulation with fixed limits and at least one independent test. Keep the input range and decision rule approved by the owner. Use `inspect_assembly` or the installed `pipes_inspect_assembly` at Admetos.

## Steps

1. Choose up to twelve adjustable settings and one to six separate challenge inputs. Include nominal values to compare isolated and joint effects. Keep at most sixteen distinct combinations beyond the base. Keep a different simultaneous assignment in `reserved`. Never copy a reserved test into the search or its grid.
2. Set `view:"structure"`. Send this small example once with `show:"plan"` to check costs without simulating. Use the actual source revision and paths for real work.

```json
{"source":"regulator","view":"structure","structure":{"tuning":{"show":"plan","request":{"settings":[{"path":"gain","down":6,"up":0}],"challenge":{"factors":[{"path":"east.monitor.start","values":[0,-0.55,0.25]},{"path":"west.monitor.start","values":[0,-0.55,0.25]}],"refinements":2},"reserved":[{"name":"Unequal reports","values":[{"path":"east.monitor.start","value":-0.29},{"path":"west.monitor.start","value":-0.435}]}],"stability":"required"}}}}
```

3. Read `replays`, `search`, `reserved` and `canRevise`. A plan never grants a draft. Change only `show` to `"brief"` to run the study. Check `misses`, `noDecay`, `spent`, `moves` and `revisions`. For an advisory study set `stability:"observe"` before the run. An advisory result can meet finite targets with growing feedback. Use `"required"` for fixed affine systems that must settle. Each change needs a new review.
4. Reuse the same request and `expected` from the brief. Fetch only the missing detail. Use `passes` for decisions and costs, `screen` for earlier misses, `grid` for assignments and final results, `stability` for modes, `findings` for individual readings. Set outer `offset` from `next`. Slot zero means Grid 1. Use `tracking` only for a requested numeric export.
5. Stop if held, unchanged or outside the agreed scope. Only for an eligible change request `show:"patch"` with the reviewed receipt. Return that patch and the original source ID to the authorized designer. A different source or setting requires a fresh read.

## Rules

A promoted case becomes design evidence. Only reserved inputs stay outside this search and screen. Report the specific operating values tested. The product does not cover all intermediate values. A finite horizon and a fixed-input decay check answer different questions. A required but unavailable verdict blocks the change. Never publish, dispatch or grant access from this review.

For a fixed affine candidate with explicit stocks, use `check-continuous-limits` to test the entire time interval, uncertain starts and shared time-varying disturbances. Keep unsupported dynamics and open intervals visible.

## Done when

Report the source, revisions, first remaining failure if present, time-window results, feedback verdict, cost, status and receipt. Give the owner the specific limits of the conclusion.
