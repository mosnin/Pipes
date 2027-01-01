# Test a candidate before publication

Use **Allow tests only** when a read-only system meets its scheduling target and still needs answer evidence. Only an authorized person can grant access. The candidate stays closed to ordinary projects and to reuse in the goal planner. The underlying workers, workspace quota and approved connections are real in a managed installation. The public lab uses isolated sample workers.

## Authorize a run

1. Open the evaluation for the exact version. Check the lower confidence bound and every routed path. A different proposed policy needs its own version and evaluation.
2. Choose **Allow tests only**. Set the number of candidate projects, from 1 to 120. One case with three repetitions consumes three candidate projects. Read the maximum cost and choose **Confirm test access**.
3. Enter approved cases, their private labels and the output task. An optional baseline must be published. Its projects cost extra and appear separately in the budget. The combined limit is 120 projects per registered test.
4. Register the test and review the combined ceiling before launching. Registration does not reserve slots. All tests of this version share the allowance. A test can stop partway through if another team uses the remaining slots.
5. Open the version and choose **Review access** to see its use, expiry, recent tests and scheduling report. Review actual grades, failed projects, spend, splits and duration. Use a fresh sample after revising a policy.

The limit covers new candidate projects started during a 24-hour window. Every start consumes one slot, including an eventual failure or cancellation. A candidate reserves at most the smaller of its plan budget and the sum of task estimates at their call limits. Costs are ceilings on charges declared to the application. Apply independent provider quotas to control actual external invoices.

## Act as an agent

- Call `list_systems` with `state` set to `testing`. Read `get_system` and compare `testing.expiresAt` with current Unix time in milliseconds. The available count is `testing.limit - testing.started`. The server rechecks the allowance at dispatch.
- Call `register_benchmark` once using a durable key. Confirm the returned ceiling against the approved budget for both versions. Launch up to four projects per request with `launch_trials`. Retry a lost response using the same benchmark and slots.
- A competing registration can consume capacity between reads. On a conflict, read `get_benchmark` and `get_system` again. Reconcile started slots. Do not repeatedly request a fresh allowance. A person decides when to stop or expand testing.
- Compare the results and return links to the version, evaluation and test. Only a person can publish a reviewed version. Use the [answer-testing skill](../../src/skills/test-system-answers/SKILL.md) and [route comparison](voting.md) for details.

## Withdraw or promote

Retiring, publishing or letting access expire closes new candidate starts under that approval. Existing projects continue under their original policies. Pause or cancel them separately if needed. Completed observations stay available. A replacement approval requires retiring the previous version state, reviewing again and registering a new test. The previous slot range cannot draw on the new allowance.

The service binds candidate test slots to the original approval revision and checks the case input and version. The application commits the project, receipt indexes and incremented allowance together under a release revision guard. It checks expiry again in storage. Competing writes can conflict without charging twice. The Admetos outbox records the approval as `blueprint.testing` with its limit, time and candidate cost ceiling. The event excludes inputs and reference answers.

[Return to the platform map](README.md)
