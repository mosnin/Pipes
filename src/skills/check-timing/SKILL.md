---
name: check-timing
version: 1.0.1
description: Add time limits to nested systems, find the first response to a trigger, explain a missed deadline or reconstruct a timed experiment.
triggers:
  - check a deadline
  - require a response after every trigger
  - inspect the timing of a recorded case
  - check a hold until recovery
tools:
  - inspect_assembly
  - simulate_assembly
  - save_assembly
  - run_experiment
  - inspect_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Check timing

## When to use

Use the studio profile. Read with systems:read. Saving versions and recording studies require systems:design. Stay in simulation unless a user explicitly requests a write. Treat recordings as private data.

## Steps

1. Read `inspect_assembly` with source, optional path and `view:"contracts"`. Use the full contract path. In the transfers example choose exercise recurring. Omit exercise only for open-loop behavior.
2. Request `simulate_assembly` with `{source:"transfers",exercise:"recurring",timing:{},limit:4}`. Keep the returned expected inside timing for the same source and observed prefix. Changing settings, clock, evidence or through requires a fresh summary. Read `timing:{contract:"recovery",view:"activations"}`, then view explain with the returned row and tick. Page with outer offset and limit. Use view conditions for untested triggers, runs for transitions or rows for a single sample. Do not request a full signal when one explanation suffices.
3. Windows include both endpoints. A guard in until holds up to the sample before arrival. Set through to the last observed tick to test a partial recording. An open result awaits evidence. An inactive trigger can leave a true formula untested. A late observed arrival cannot erase a missed deadline. The strongest margin can occur after the first arrival.
4. For edits read view program and preserve the row order. Use `patch:{path:"primary",local:true,edits:[{op:"contract",value:program}]}` with a complete relative contract. Local isolates that instance. A shared edit reaches all instances. The last row decides. Verify on the model step and again with finer true. The timing field inside patch configures the clock.
5. For an authorized study use the saved release, paired true, a distinct validation condition and an explicit scenario. Read `inspect_experiment` with study and view coverage for fewer triggers. Request view timing with study, case index and optional timing query to rerun one case. Never replace recorded inputs. Use view replay to verify the full receipt. A matched case can still fail.

## Done when

Report the source, origin, instance, clock, trigger coverage, deciding sample, unit and any unobserved interval. Flag missing triggers before proposing changes. Only describe sampled behavior. Leave changes in draft for human review.
