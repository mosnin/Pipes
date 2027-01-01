# Feedback systems

[Try a delivery decision](https://docs.admetos.si/pipes/lab#/systems?network=dispatch) or [read the operator guide](https://docs.admetos.si/pipes/feedback). These examples are synthetic. The connected product runs the same checked plan with leased work and reported charges.

## The boundary

Publish two read-only systems. Each can contain other systems, including its own review cycles. Choose an author entry, author answer, reviewer entry and reviewer result. The selected entry must be able to pass data to the selected exit on every reachable route. A scheduling wait does not meet that requirement. Every exit must be resolved on every path. Combine conditional results first. Workflows, human approvals, external effects and measurement tasks have separate execution contracts and cannot be included in a feedback team.

```mermaid
flowchart LR
  I[Project input] --> A
  I --> B
  subgraph A[Dispatch desk]
    R[Rank offers] --> S[Choose service]
  end
  subgraph B[Arrival check]
    X[Estimate arrival] --> J[Return margin]
  end
  S -->|Selected answer| X
  J --> Q{Margin sufficient}
  Q -->|Yes| Y[Release original answer]
  Q -->|No, another round| R
  Q -->|No rounds left| H[Withhold]
  Q -->|Unreadable| H
```

The project input is common. All other team entries wait for completion. On revision only the designated author entry sees the immediately preceding answer and critique. A reviewer entry gets the current answer. A successful gate forwards the original author result. A malformed decision, a failed team or a final rejection cannot forward an answer. Rejected candidates and review text remain in the project journal for authorized inspection. A principal with broader read access can retrieve them separately.

[Compilation](../../src/domain/cloud/feedback.ts) expands 1 to 8 rounds into conditional tasks, direct input edges, waits, field checks and exact result merges. It checks up to 128 tasks, 32 reachable paths, 256 instances and 16 levels. These limits apply to the combined project. The final step checks the last reading directly. There is no unchecked default answer. The Budget, Limits and Evaluation views use the same immutable plan. Simulations estimate execution feasibility. They cannot decide if a shipping forecast is right.

A person can authorize a limited test or publication after simulation. The service rechecks pinned feedback teams and binds their revisions to that decision. An existing release carries its own frozen copy. Retiring a component does not cancel active projects or revoke prior parent publications. Pause or retire affected versions explicitly using Where used.

## One observed failure

The [sample](../../src/app/preview/dispatch-example.ts) compares the first choice to the final answer and also runs an independent single-pass baseline on the same twelve inputs. That creates 24 projects. The reviewer reads forecasts. A separate synthetic arrival table scores the least expensive on-time service.

Case 4 forecasts Economy at 62 minutes against a 60 minute limit. The actual simulated time is 58 minutes. The reviewer requests a revision and accepts Priority. Priority arrives in 48 minutes and costs 14 units. Economy costs 8. The grader marks the change as a loss. Compare case 8, in which all forecasts miss and the withheld final service would have been correct.

| Review | Reached | Accepted | Wrong acceptances | Correct sent back | Correct withheld |
| --- | ---: | ---: | ---: | ---: | ---: |
| First | 12 | 4 | 1 | 2 | 0 |
| Second | 8 | 5 | 2 | 0 | 0 |
| Third | 3 | 2 | 0 | 0 | 1 |

The first proposals got 5 of 12 right. The final outputs got 8 right, with five gains, two losses and five ties. The two-sided exact paired probability under equal win and loss odds is 0.453125. The study is too small to establish a reliable advantage. Costs were 19,440 simulated microdollars for one pass and 81,420 for the reviewed version. Work after the first reviewed round cost 38,940 microdollars. Review quality and answer quality are separate metrics.

A second replay with two rounds and a minus two minute cutoff got 7 correct. Three answers improved, one worsened and two were withheld. Changing both parameters prevents attribution to either one alone. Use new trials to evaluate a chosen change.

## Agent access

The [procedure](../../src/skills/run-feedback/SKILL.md) covers Admetos and direct MCP. The feedback profile exposes eleven tools, including draft refinement for [review cutoffs](review-cutoffs.md). Workers can use a separate seven-tool profile. Profile selection limits discovery. Authorization, role and tenant checks still apply. For direct calls, choose a published entry with `get_system` and `feedback: ""`, then send `draft_system` the name, goal and feedback object. Pass the returned output to `register_benchmark`.

- `project_queue` filters before offering reserved work. With the same filters pass its optional continuation cursor to skip a long run of reserved jobs. The current lease decision checks eligibility again.
- Each task can have multiple enclosing duties. By default an identity that took an author lease cannot take a reviewer lease for the same feedback scope. Failed attempts count. Setting separate to false allows shared credentials. Different grants alone cannot demonstrate human or model independence.
- `work_project` returns the named inputs, round and required field type. The worker packet omits the grading key. A separate private grader uses the result after the attempt closes. Keep credentials, thresholds and answer keys out of shared prompts.
- `get_project` takes an exact feedback path for the recorded rounds. Pass an empty string for the root. Task details require a separate request. `get_benchmark` reports round grades only after all registered projects have closed. A withheld result earns no credit. Missing first results are excluded from paired comparisons and reported separately.

## Evidence

[Self-Refine](https://arxiv.org/abs/2303.17651) motivated separating generation, feedback and revision. [Reflexion](https://arxiv.org/abs/2303.11366) motivated carrying the last critique. The implementation only transfers explicit inputs. [Huang et al.](https://arxiv.org/abs/2310.01798) motivate checking reversals and using a distinct grader. The [pstack arena](https://github.com/backnotprop/pstack/tree/8b6f0a1/skills/arena) inspired separate duties and inspecting disagreements. None of these sources establishes an effect size for a deployed team.

```sh
SYSTEMS_PRO=../systems-pro LEAN=lean node scripts/verify-feedback.mjs
npx vitest run tests/unit/cloud-feedback.test.ts tests/unit/fleet-worker.test.ts
npx playwright test tests/e2e/feedback.spec.ts
```

[The independent runner](../../scripts/verify-feedback.mjs) enumerates all sequences of 1 to 8 below-cutoff, on-cutoff and invalid readings. On 9,840 traces it checked 32,176 lease claims including 2,680 retries, and 19,656 refused claims by the opposing team. It observed 4,916 acceptances, 4,916 invalid stops and 8 exhausted limits. Repeated suffixes after early stopping count as distinct input sequences. These frequencies are test coverage, not empirical reliability.

Systems Pro revision `2a43ecd143eb8410d6435496d3a6e59139937e8f` matched all 288 path, budget and retry checks. Of those, 131 exceeded the selected limits. No check authorizes an external action.

[Eight Lean 4 results](../../kernels/feedback/Feedback.lean) establish first-match selection, delivery, withholding, suffix independence, invalid-stop behavior, prefix charges, cost ordering and coverage on fixed traces with a lower-bound integer cutoff. Lowering the cutoff cannot increase charges on that same sequence. It can admit an incorrect answer. The proofs assume recorded charges and cover the formal model. [Scheduler tests](../../tests/unit/cloud-feedback.test.ts) separately exercise composition, transactions, retries, trial disclosure and worker identities.
