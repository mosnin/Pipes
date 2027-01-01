---
name: check-continuous-limits
version: 1.0.0
description: Bound an installed affine system between samples, localize a possible crossing and play a shared input history.
triggers:
  - check what happens between readings
  - test correlated loads and uncertain starts
  - locate the earliest possible continuous limit crossing
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Check continuous limits

## When to use

Use for a fixed continuous model with explicit stocks. A nominal pass or a stable equilibrium can still hide transient failures. Use the active workspace and a reviewed release. Request only `systems:read` and `inspect_assembly` (`pipes_inspect_assembly` via Admetos). No system changes, tracking uploads or production actions.

## Steps

1. Send `{"source":"drift","view":"structure","structure":{"continuous":{"case":"alias","refinements":10,"maxGap":0.015}}}`. Output rows give path, finite status, all-time status, first open cell and first violated reading. Null means no such index. Times are elapsed. Store source and expected.
2. For a different source, discover `show` set to `cases`, `stocks`, `constants` or `outputs` alone inside continuous. Use a listed case or a `plan`. Example for regulator is `{"duration":26,"settings":{"gain":8.926219649139105},"inputs":[{"path":"east.monitor.start","lo":-0.55,"hi":0.25},{"path":"west.monitor.start","lo":-0.55,"hi":0.25}],"targets":[{"path":"east.queue.offset","hi":1.5}]}`. Use `show:"plan"` without refinement to estimate work. Inputs stay fixed. Starting errors use `starts`. Each `rates` entry has state, signed rate and optional channel. Use identical channels only for the same time signal.
3. Omit show for a summary. Up to 10 refinements double the grid. A positive maxGap requests a tighter earliest window. Stop on a verdict or budget. Repeat all options with expected. Read `bounds` for one zero-based target. Use `windows` at the first open cell or `points` at the witness. Page using offset and limit outside structure, following next. Ask for `passes` only if needed.
4. For a witness use `show:"play"` with driver `first`, `peak`, `trough` or `threshold`. Request detail for extra samples. For threshold choose a nonnegative scale above failsAbove. Replay rows give path, terminal lower and upper bounds, first confirmed index. For the same input use `series` with observe, or `end` for final stocks. Use `set`, `turns` and `rates` for physical reconstruction. Turns are half-open grid indices in time order, levels in channel order. For local comparison request `metrics`. Treat numerical values as private.

For an approved comparison of discrete settings and reading costs on this model, pass the original plan as a trial to `choose-an-operating-policy`. Fix distinct controls for the conditions and choices. Never treat a trial input as a measured reading.

## Done when

Report the revision, clock, horizon, output, earliest bracket, replay and unresolved cases. Distinguish a witness from a guarantee for all inputs. Report all-time safety only when allTime is safe.

## Stop conditions

Stop on unsupported dynamics, stale identity or mismatched scope. An open interval needs further investigation. Do not combine separate output witnesses into one trajectory.
