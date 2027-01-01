---
name: place-channels
version: 1.0.1
description: Find low-cost sensor or actuator sites in a nested model, replay a hidden state and hand off a pinned placement for independent review.
triggers:
  - place sensors
  - choose actuator locations
  - test observability or controllability
  - lose one channel
tools:
  - inspect_assembly
  - save_assembly
  - draft_system
  - get_system
  - evaluate_system
  - get_evaluation
capabilities:
  - systems:read
  - systems:design
---

# Place channels

## When to use

For a continuous model with visible stocks. Use the studio profile for inspection. Read-only work needs systems:read. Use the designer profile and separate write permission to draft a review. A worker can use the studio profile to retrieve evidence if its grants allow this.

## Steps

1. Ask `inspect_assembly` for `{"source":"tanks","view":"placement"}` or substitute an authorized `fs_` release. Compare `structural` with `selected` and inspect `status`, `drift`, `uncertain` and `search`. Site numbers start at 1. A lower rank than the state count indicates missing directions. Losses count single outages that failed the chosen checks.
2. Put options in `placement`. Keep `source` and the outer `view` fixed. Request `{"view":"sites"}` for paths, prices and units. Use `routes` for scaled influences, `groups` for required components, `rank` for a witness or `losses` for independent outages. Use top-level `offset` and `limit` to page. Supply the returned `expected` on subsequent reads of the same case. Omit unchanged defaults.
3. For a new case supply `placement.spec`. Choose `kind` sensor or actuator, `check` local or structural, and `tolerate` 0 or 1. Specify installed and blocked arrays by full stock path, integer prices by path, optional added budget, positive scales, constant overrides in settings, sample index in tick and numerical tolerance. Explicit prices replace the preset. Missing sites then cost one unit. Re-read the summary after changing any input.
4. For rank, losses or replay choose a layout in `placement.choice` from initial, structural, selected or all when available. For sensors with a hidden direction try `{"view":"replay","choice":"structural","fraction":0.1}` and then -0.1. Optionally supply `lost` as one sensor path. Keep at least one working sensor. Compare delta, observed peak, new breaches, invalid and converged. Never perturb real assets.
5. Request proof only for an independent integer assignment audit. Verify the generated Lean text in a trusted local environment following your organization's code policy. Check matrix and prices separately. Structural coverage assumes independent nonzero coefficients. Linearized rank at one instant cannot establish practical detection, stability, input authority or failure independence.
6. With explicit write authority use `save_assembly` to pin the source when needed. Request `placement.view` request and pass its complete reply unchanged as `draft_system.placement`. Check the draft with `get_system`. For a claimed review use the task's `placementSystem` as the version, including when mounted in a larger project. Team members use `inspect_assembly` with `{"view":"placement","placement":{"system":"bp_…","view":"summary"}}` and no source or spec. If authorized, evaluate the draft with `evaluate_system` and read `get_evaluation`. This measures the review schedule only. Keep publication, launch, equipment changes and human decisions out of this skill.

## Done when

Report the source, placement ID, site paths, incremental cost, rank, unobserved or unreachable directions, failed outages and unresolved assumptions. A search limit leaves the constrained minimum open. Stop on stale evidence, missing rights, unsafe conditions or a budget shortfall. A review may document a failure.
