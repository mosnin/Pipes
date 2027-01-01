---
name: verify-handoffs
version: 1.0.0
description: Prove decay under every allowed regime change, find a growing cycle or check a longer minimum hold for a nested system.
triggers:
  - test a rotating control policy
  - prove handoff stability
  - find a minimum dwell time
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Verify handoffs

## When to use

Compare two trajectories with the same sequence of continuous affine regimes, the same switch times and no state reset. Use signed stock and finite lag deviations. For Admetos use admetos_search and admetos_call with exposed pipes_ names. Direct clients can request just simulate_assembly. A successful model check cannot authorize execution.

## Steps

1. With systems:read start with simulate_assembly and `{"source":"handoff","switching":{}}`. For another version send its source. If there is no stored policy, give switching.plan with modes like `[{"id":"staff","name":"Staff","settings":{"phase":0},"hold":1,"next":["work"]},{"id":"work","name":"Work","settings":{"phase":1},"hold":1,"next":["staff"]}]`. Each regime starts from the source defaults. Hold is a lower bound in system time units. A regime can last indefinitely. No switch resets a state.
2. Keep the same source, scope, plan and returned expected in switching. A changed plan or boundary needs a new summary. Use show regimes, edges, tree or matrix one page at a time. Outer offset follows next. A nested scope holds every outside deviation at zero. Recheck the root before recommending anything.
3. Common proves decay for arbitrary switching and the convex hull of rate matrices. Dwell proves decay for the declared transitions and holds. Fixed means one listed regime fails strict decay. Cycle proves growth on a repeatable admissible word. Unresolved gives no guarantee. Finite switching on bounded intervals is assumed. Do not infer safe limits, safe peaks, tracking of changing targets or safety of the physical installation.
4. Inspect show witness for a growing cycle or energy and edges for verified forms and positive pivots. Raw interval endpoints and energy entries are integers scaled by 2^112. For a disturbance use response then samples with step 0 through steps. Optional trace takes input, amplitude, repeats and a closed schedule of id and duration pairs. Compare corresponding handoffs on the two separate clocks.
5. Use show floor only if the summary lists a floor. A tight floor has a counterexample one tick below it. Other suggestions are sufficient. Recheck that returned plan in a new summary. To retain a changed root policy, with systems:design call save_assembly with the same saved source and patch.switching containing plan and the new expected. Check the resulting version. This records a model policy without applying runtime changes.

## Done when

Report the source and expected reference, boundary, assumptions, outcome and smallest proven hold if available. Include a repeatable counterexample or the checked energy conditions. Separate unresolved intervals and model evidence from actual deployment.
