# ADR 0007: Evals as nodes, and recursive improvement under outside governance

Status: proposed (2026-12-08). Part of ADR 0005. Formal model: spec section 6.

## Context

Loops in Pipes store up to five measures that nothing reads yet
(docs/loops.md). Admetos ADR 0030 defines claims and verdicts as the one shape
for "did it work", with the rule that the claimant never grades its own claim.
The owner wants systems to improve themselves recursively through loop evals
and system evals. The literature is clear on the failure mode: optimising a
measure degrades it as a measure (Goodhart; Manheim and Garrabrant 2018), held
out data reused adaptively overfits (Dwork et al. 2015), repeatedly checked
fixed-sample tests inflate false positives, and self-improving scaffolds have
tried to disable their own constraints (STOP, Zelikman et al. 2023).

## Decision

| # | Decision | Reason |
|---|---|---|
| 1 | **An eval is a node** with a versioned definition: target, unit, metric, data split, estimator, uncertainty and decision rule. Its output is an evaluation flow to what it judges. | Evals get the same versioning, tracing and composition as everything else, and can themselves be evaluated. |
| 2 | **Loop evals** judge one loop per iteration; **system evals** read only a system's outer ports (law V1). | Boundary-only system evals are what make refactoring the inside safe and keep evals composable across levels. |
| 3 | **Probabilistic outputs are graded with proper scores** (Brier, log) and reported with calibration. | A system cannot gain by misreporting its confidence. |
| 4 | **Promotion is decided by anytime-valid sequential tests** (mixture SPRT, confidence sequences), with non-inferiority tests on guard metrics and online false discovery control across experiments. | Evidence can be read as it arrives without inflating error rates; the share of wrong promotions is bounded. |
| 5 | **The improvement operator** is: propose, bound the change, tag its leverage point, screen on dev, test on held out, request promotion through Govern, canary with automatic rollback, archive. It is the same at every level of recursion. | One loop, defined once, applied fractally. |
| 6 | **The Goodhart guard** has one countermeasure per variant: held-out promotion data (regressional), bounded change and coverage checks (extremal), outcome guard metrics (causal), evaluator independence (adversarial). The protected set is answered through a reusable-holdout mechanism with a query budget. | Each variant of Goodhart's law has a different cause and needs its own remedy. |
| 7 | **Governance is never inside the loop it governs** (rule D4). The operator may write versions of the system; it may not write evals, their data, guard lists, rate limits, rollout fractions, its own code or Govern policy. Those belong to the level above; the top level is people. Enforced by permission, by Govern policy and by test. | The improver must not hold the keys to its own constraints. |
| 8 | **Bounded rate of change** (D1, D2): a change distance limit and a promotion count limit per window, set by people; the interval between promotions is at least the eval horizon plus the feedback delay. | A loop that decides faster than its evidence arrives oscillates (delay margin). |
| 9 | **Monotone on the protected set** (D3): promotion requires protected metrics to pass non-inferiority, so the protected score does not fall except with a stated, bounded probability. | A Lyapunov-style guarantee, stated with its limits: it is about the chosen measure and distribution, not the world. |
| 10 | **Rollback is always allowed and needs no approval** (D5); it restores an earlier approved hash exactly. | Tightening is free in Admetos (ADR 0026 decision 2); returning to an approved version is tightening. |
| 11 | **An agent's improvement claim is an ADR 0030 claim**, graded by Pipes' eval as a versioned probe. People's changes are evaluated the same way but publish no claim (people are never graded). | One track record for agents across Admetos; Govern can show it on approvals and mandates. |
| 12 | **Evals of evals**: an eval may target an eval. Meta-metrics are agreement with a human-graded set, power to detect seeded faults, test-retest stability and bias checks. The regress ends at a human-graded set. | A judge nobody checks becomes the thing being optimised. |

## Consequences

- `src/domain/evals/` (S6), `src/domain/improvement/` (S9).
- New permissions: `evals.manage` and `improvement.manage` (Admin, people
  only, like `loops.manage`); `systems.promote` (Admin, people only) for
  promotion inside Pipes. No MCP tool promotes.
- Loop measures (docs/loops.md) become loop evals; the stored measure shape is
  read by S6 without migration.
- The improvement operator is off by default per system; turning it on is a
  person's decision with the bounds set at the same time.

## Rejected

- **Promoting on the dev set or on a single fixed-sample test.** Overfits and
  inflates false positives.
- **Letting the operator tune its own thresholds.** Violates D4.
- **A model judge as the default grader.** Allowed only as a versioned probe
  that is itself evaluated (decision 12).
- **Proof-gated self-modification (Gödel machines).** Proofs of usefulness are
  unavailable for real systems; statistical evidence with bounded error is the
  achievable standard.
