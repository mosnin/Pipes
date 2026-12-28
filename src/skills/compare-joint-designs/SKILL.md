---
name: compare-joint-designs
version: 1.0.1
description: Search subsystem replacements and numeric settings together, check what fails after each removal and reserve independent conditions for one choice.
triggers:
  - tune a system and its controls together
  - test interactions between changes
  - check if a component is required
  - compare overhead crane designs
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

# Compare joint designs

## When to use

Use when a change may help only in combination with a second change. Request the studio MCP profile. Start with systems:read. Recording a study or version requires systems:design in the intended workspace. The public lab is local.

## Steps

1. Inspect the sealed source with `inspect_assembly`, view `architecture`. Use the search-architectures skill to define positions and a compatible library if needed. Pin the reference conditions, criteria and independent reserved cases.
2. Use `inspect_experiment` with `view:"plan"`, `release` and `spec`. Set `synthesis` and optionally `axes`. Each axis has a control path and numeric values. Installed values stay available. Use controls outside replaceable branches. Keep design settings out of conditions.
3. Check `runs`, `complete`, `screening` and `reserved`. A partial plan can miss designs. With write access send exactly the same release and spec to `run_experiment` with the returned `expected`. Recheck a stale request before retrying.
4. Read `selected`, `confirmed` and `search.frontier`. Ask for `view:"effects"` with the study ID. Omit candidate for the selection. Follow `next` as `offset`. Use `without.failed.index` to inspect one failing case. The check ordinals in `criteria` are zero based. A missing effect or necessity flag means unknown. Averaging requires reliable measurements for every combination. An average contribution concerns one worst reading. It can conflict with another limit.
5. Page `frontier` for alternatives, `cases` for evidence and `replay` for integrity. Only the selection and baseline ran on reserved cases. Prioritize failures and remaining uncertainty. Derive a new version with `derive_assembly` after a matched, confirmed review and authorization. Keep the library and original evidence.

## Example

Save `{"source":"crane"}` using `save_assembly`. Use its ID for R. Use P for the returned expected ID and S for the recorded study.

```json
{"view":"plan","release":"R","spec":{"preset":"crane"}}
{"release":"R","spec":{"preset":"crane"},"expected":"P"}
{"study":"S","view":"effects","limit":3}
{"study":"S","view":"replay"}
```

Use the preset alone on the original example. It screens 27 designs. Removing any one of the three changes from design 17 breaks a requirement. These example loads are now public.

## Limits

Up to six controls, 64 supplied values per control, 32 positions, 60 proposals and 128 simulation runs per study. Model and computation limits also apply. Costs cover replacements. A passing simulation cannot certify hardware or establish production safety. Do not reuse exposed cases to claim a fresh validation.

## Done when

Return the source and study IDs, tested counts, selected changes, effects coverage, first failed checks, reserved verdict and next independent test. State what remains unobserved. Share numeric evidence only with approved recipients.
