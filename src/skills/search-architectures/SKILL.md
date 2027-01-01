---
name: search-architectures
version: 1.1.1
description: Select compatible nested implementations under a shared cost limit, check performance and mission risk, and validate one frozen configuration.
triggers:
  - search architecture choices
  - compare subsystem alternatives
  - optimize component placement
  - evaluate a design frontier
tools:
  - inspect_assembly
  - save_assembly
  - run_experiment
  - inspect_experiment
  - derive_assembly
capabilities:
  - systems:read
  - systems:design
---

# Search architectures

## When to use

Use to change whole implementations. Use verify-a-design for tuning numbers alone. To vary replacements and settings in the same comparison, follow the compare-joint-designs skill. Request the studio MCP profile. Start read-only. Record experiments and save versions only in the intended workspace with write access.

## Steps

1. Call `inspect_assembly` with `source` and `view:"architecture"`. Keep the source version and the compact list of positions. Request specific paths for ports, limits and measurements. Inspect failure coverage when ranking mission risk. Never treat an omitted cause as a working component.
2. To reuse the installed library, skip editing. Otherwise use `save_assembly` with a complete `patch.family` including `variants` and `slots`. A variant has an ID, whole-number cost per installation and a source system. Use a saved version or a path inside the original. Omit both to keep an existing implementation with the same ID. Positions are distinct, non-overlapping subsystem paths. Each lists its allowed IDs in `options`. Installed choices cost zero. Keep the same external ports, measured variables, units, resource rules, scenario and time basis.
3. Reserve independent conditions before searching. Set operating variables outside all replaceable components. Choose one priority, trial limit, ceiling and seed. Call `run_experiment` on the immutable release. Each candidate runs at both time steps. Leave enough room for two runs per reserved case for each of the original and chosen designs. Stay within 128 simulation runs.
4. Read `confirmed`, failures and the search counts. Page `inspect_experiment` with `view:"frontier"` for distinct passing trade-offs. For a failed pair inspect one case index and use `resolution` when necessary. Use `replay` to verify the stored result. Do not select another design on the same reserved cases.
5. Report source, study ID, assumptions, number affordable and evaluated, invalid designs, installation plan, cost, risk basis, worst reading, reserved outcome and any uncertainty. Avoid claims of an optimum for partial coverage. If asked, call `derive_assembly` with the study alone for a confirmed design. Only pass an explicit candidate for a requested exploratory draft. Retain the source library for subsequent searches.

## Example

Save the built-in `pumping` source once, then send its returned ID as `release` with the following `spec`.

```json
{"synthesis":{"priority":"cost","budget":15,"trials":60,"seed":33731},"objective":{"reading":3,"direction":"max"},"design":[{"peak":61}],"validation":[{"peak":63}]}
```

Read the two non-dominated configurations. Only the selected cost-first design has a reserved result alongside the original. These are synthetic demands and component probabilities. Treat the result as evidence about this model only.

## Limits

At most 16 alternative implementations, 32 positions, 128 assigned options and 60 trial designs. Search can stop earlier on resource limits. Only the declared implementation options are explored. Additional structural proposals require new library versions. Preserve the original decision and obtain fresh reserved conditions for another attempt.

## Done when

A reader can recover the original release, reproduce the study, identify the selected assignments and compare the result with the baseline. Report any invalid or untested designs, cases where the selection failed and which operating conditions can no longer serve as fresh validation.
