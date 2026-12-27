# Test a scheduling policy across operating conditions

[Service recovery example](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=stress) · [Product map](README.md) · [Agent skill](../../src/skills/stress-test-a-policy/SKILL.md)

A repair desk uses the same intake and human handoff for remote repairs and field visits. An average can hide slow visits. Open a scheduling report, choose **Stress test**, and check each path before deciding whether to retest a change. This view uses the same version, costs, routing rules, retries, dependencies, votes and scheduler as the report. It does not run agents, contact a provider, exercise a physical device or measure real service.

## Walk through the example

1. The starting mix is 70% normal service, 20% slow service and 10% outage. The test can move 15 percentage points between conditions. The white point sets the center. Drag it or enter numbers. Normal takes the remaining share. If the edited share would push the total above 100%, the other input gives up the excess.
2. Select **Proposed**. The blue area meets the target on every path under the simultaneous bounds. The dashed contour uses simulated proportions. The orange area shows the mixes under test. The orange point is a witness for the smallest lower bound. A tie can have several witnesses.
3. Field visits limit the example. Shifting 15 points from normal to slow makes the adverse mix 55 / 35 / 10. Its lowest simulated estimate is 92.9%. The corresponding 95% lower bound is 88.9% for a 90% target. Neither the target nor the approved range should change after looking at the estimate.
4. Open **Inspect a proposed failure**. The example at seed 587245442 retries error history collection. The field lookup runs from 35.476 s to 136.893 s. The handoff is still running at the 156 s deadline. Its scheduled finish is 173.446 s. Follow any timeline row to its task inside the component. **Locate task** opens the terminal task.
5. Each single-task probe reduces the relevant input by 20% while keeping queue ranks, branch decisions and random draws fixed. In this one case a field lookup estimate of 32.8 s instead of 41 s would finish the whole repair brief at 153.163 s. Treat the difference as a hypothesis. Compare service traces and run a new study before changing any assumption.
6. Try **All mixes**. At 100% slow service, 205 of 256 proposed field trials pass. Reset. **Use supported shift** explores a narrower question, ten points in this example. It never updates the original requirement. For the rehearsal only, create a checked draft, inspect its fresh confirmation and use **Recheck source study**. Outside the lab, only submit an operating range authorized independently of the result.

## What the results mean

- The scheduler first selects a policy on training cases. An ordinary held-out report remains mandatory. The stress test fixes both schedules before generating a separate deterministic challenge. It skips seeds from training, the overall holdout, path checks and the following confirmation. The two schedules see matching task and attempt draws at each seed. The same draw also links normal, slow and outage trials within a path.
- Normal service uses the scheduler's duration and failure model. Slow service doubles sampled time. Outage multiplies the failure probability by 2.5, with certainty at or above one. Paths are enumerated and forced individually. This is a robustness test, not an estimate of how frequently a branch occurs or whether a classifier selects it correctly.
- Each path and condition gets up to 256 trials. The common count is the smaller of 256 and the integer part of 2,359,296 divided by six times the number of paths times the number of tasks. Fewer than 96 trials is an error. At most 32 paths and 128 tasks are accepted. The task-visit budget is before retries. The output counts paired comparisons, which need not be independent.
- For each distinct policy, path and condition use the exact one-sided Clopper–Pearson lower limit with tail probability 0.05 divided by the number of cells. Zero passes gives zero. Otherwise invert the binomial tail and round down to six decimals. Identical policies count once. Bonferroni protects the joint family under independent binomial trials within each cell. Dependence across paired cells is allowed.
- On that simultaneous event, any nonnegative weighted sum of cell lower bounds also bounds the corresponding mixture. This extends to every blend in the diagram for this fixed pair. It does not give an experiment-wide guarantee across repeated searches, cherry-picked systems, correlated incidents or inaccurate inputs.
- Total variation is half the sum of absolute changes in the shares. To find the worst admissible blend for a path, transfer mass from the highest rate to the lowest, then from the middle rate if needed. A point estimate and a lower bound can have different adverse blends. The table reports the bound's blend. Intersecting the path inequalities with the simplex gives the supported area. The numerical check uses unrounded weighted bounds. The displayed limit is the largest whole-point shift that passes on every path, or none if the center fails.
- Cost per success divides the weighted simulated spend by the weighted pass fraction at the selected path's adverse bound. With zero passes it is unavailable. P95 includes time consumed before a stop. A short failure can lower this statistic. Traces clip in-flight work at termination. The single-case probe changes duration on a deadline, cost on a budget failure or failure probability on an exhausted retry. Unit-valued inputs are rounded. All probes leave the source immutable.

## Agent calls

Use direct Fabric1 MCP with the exact report ID. A reader needs only `systems:read` and `get_evaluation`. Add `systems:design` and `evaluate_system` for new reports. Grant `refine_system` separately to a client authorized to create drafts. A profile only shortens discovery. [Named grants](agent-permissions.md) enforce access.

| Need | Arguments for get_evaluation |
| --- | --- |
| Compact decision | `{"report":"<id>","stress":{"mix":[70,20,10],"shift":15}}` |
| All path rows | `{"report":"<id>","stress":{"show":"paths"}}` |
| Diagram vertices | `{"report":"<id>","stress":{"show":"region"}}` |
| One path | `{"report":"<id>","stress":{"path":2}}` |
| One retained failure | `{"report":"<id>","stress":{"path":2,"incident":"slow"}}` |
| First 20 timeline events | `{"report":"<id>","stress":{"path":2,"incident":"slow","offset":0}}` |

Carry the approved mix and shift into each request. Missing fields default to the example values. Use the returned next offset to page. The path index starts at one. Trace offsets start at zero. A case summary includes up to three successful single-task probes. Missing observations return an error. Do not combine a stress request with full report mode.

Only `review` supplies a proposal. The original report must qualify, the schedule must change, all path bounds must pass and the proposed schedule must lose zero previously passing cases, even in a condition outside the requested range. A digest binds the workload record, policy pair, report, version, service mix, shift and decision. Supply the proposal unchanged to `refine_system`. The server recomputes it before creating a draft, then evaluates the new version on its own seed. Repeating the same request reuses the content-addressed version. No credential, authorization or release is encoded in the digest. An ordinary refinement without this optional check carries no operating-range evidence. A reviewer must make the publication decision.

**Export study** saves synthetic evidence and geometry as `fabric1.operating-range.v1`. Keep identifiers and seeds with the source version to reproduce it. A sample workspace exists only in its browser tab. Shared links to the example rebuild fixtures. They do not recover private reports.

## Verification and references

- Run `node scripts/verify-regime-mix.mjs` to compare the optimizer, support regions and shift thresholds with an independent search across all 5,151 whole-percentage mixtures.
- Run `python3 scripts/verify-operating-bounds.py` with SciPy and installed Node dependencies to check 33,228 tail limits. Unit and integration coverage lives in `tests/unit/operating-mix.test.ts` and `tests/unit/cloud-mcp.test.ts`. Browser coverage in `tests/e2e/operating-mix.spec.ts` checks two themes, four sizes, replay, nested links, changed limits and source reproduction.
- Product Pro's controlled selection exercise compared eight pairs under nine loss and prior settings. The walkthrough puts the adverse bound beside the point estimate, a path beside the aggregate, a trace beside the terminal task, and a new confirmation beside its source. This is a synthetic design check.
- Rahimian and Mehrotra, [Distributionally Robust Optimization: A Review](https://arxiv.org/abs/1908.05659), section 5.1.3, motivates the total variation set. The three-condition model and the draft requirements are Fabric1 design choices.
- NIST/SEMATECH [binomial intervals](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm) and [Bonferroni's method](https://www.itl.nist.gov/div898/handbook/prc/section4/prc473.htm) give the statistical basis.
