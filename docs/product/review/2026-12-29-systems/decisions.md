# Engineering decisions · 29 December 2026

The [previous review](../2026-12-28-control/decisions.md) covered 79 product areas. Product Pro revisions 16 through 19 retain those records and add 19 areas. Reviewers can trace the [current application](../../current.json), [release evidence](../verification.json) and [sample and guide revisions](release.json) separately.

## Changes a reviewer can exercise

| Source | Who needs a decision | Evidence to inspect | When to reopen |
| --- | --- | --- | --- |
| `6cb926c`, `000f23d` | A system owner wants a replacement with fewer observations. | Compare the caller and peer [event contracts](../../interfaces.md) and inspect the [reports](../../sensor-policy.md) that the controller can actually distinguish. | A new requirement or hidden refusal changes the available decisions. |
| `6b547e3`, `ccc3c32`, `5255cf9` | An administrator has a limited tool budget for several agents. | Compare [individual access](../../assignments.md), [separate roles](../../fleet-access.md) and [installation gaps](../../installation-coverage.md). Keep agent discovery separate from the advertised product contract. | New identity, organization, grant, tool definition, role or installation. |
| `e695e70`, `3e537e5` | A designer needs to change a coupled installation gradually. | Inspect [interaction effects](../../contributions.md) and every [partial batch](../../transitions.md). | A different batch boundary, admissible order or unavailable intermediate system. |
| `582b1d1` | Two teams have incomplete knowledge of each other’s work. | Test [windows](../../dispatch-windows.md) and [independent assignments](../../handoff-projects.md). Simulate a lost [observation](../../handoff-observers.md) and recover the original receipt. | Unknown delivery, wrong occurrence, expired authority, elapsed deadline or an observation the policy never allowed. |
| `582b1d1`, `5255cf9`, `be1ac39` | A reliability lead wants to shorten outages with one shared crew. | Compare [repair choices](../../repairs.md) and [time above budget](../../outage-risk.md). Hold back a [later interval](../../repair-rates.md) and inspect the selected [MLflow measures](../../repair-tracking.md). | Clock changes, missing observations, dependent faults or an unfair holdout. |
| `be1ac39`, `5e39f1f`, `18f2656` | An engineer wants to rely on a second branch of one nested system. | Expand [installed copies](../../structure.md) and check [directed route witnesses](../../separation.md). In the evaluation, hold the [work mix](../../work-mix.md) constant before attributing a delivery gain. | A changed binding, shared component, observation period or uncovered group. |
| `d1360b5`, `0a3287a` | An engineer needs a price for keeping three routes open. | Compare [common events](../../causes.md) and a [protection plan](../../protection.md). Check that coverage and cost refer to the same installed release. | A changed occurrence, omitted loss, different price, conflicting control or incomplete search. |
| `d1360b5` | An operator investigates a storage timeout. | Rehearse [bounded recovery](../../storage-recovery.md) on a disposable provider. Check the ambiguous write separately. | Another server, tenant, request class or error needs its own evidence. |

## Meaning of the checks

- [Implementation index](../../current.json) associates each area with an owner, user decision, implementation, tests and interruption path. [Change coverage](../change-scope.json) reports direct citations separately from supplemental regression assignments. Several features share tests. Count each suite once.
- The source run left one browser harness pending. Two separate connected runs exercised that harness under ordinary and operator settings. The combined record counts the harness once. It includes an injected timeout and a denied operator request. The development suite ran with a disposable provider and the development filesystem cache disabled. It used a mock account.
- Browser records cover exactly one of three environments per spec file. The public group requires identical test identities and counts on build, staging and public hosts. Test evidence concerns these releases, inputs and environments. It supplies no latency target or guarantee of tenant readiness.
- Product Pro challenged the map with deliberate defects. An audit that catches every challenge still depends on owner review, representative cases and fresh production checks.

## Release boundary

Anonymous Accounts discovery and product identity matched. Registration lacked `connections:read`. Sign-in mode, event contracts and object declarations differed. The published service listed 41 tools against 73 in this release. [Cutover](../../cutover.md) remains an independent owner decision. Keep production traffic, scheduled Workers, projections and autonomous external actions on hold until each applicable check and role is approved.

## Reproduce

Start with the instructions in the [engineering blueprint](../../ACTIVE.md#reproduce-the-review). To capture another review, update the pinned revisions, source guide, decisions and scenario coverage. Check out the exact reviewed source. Use the matching suite reports and the anonymous discovery result.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py --write --capture \
  "$UNIT_REPORT" "$SESSION_REPORT" "$SESSION_LOG" "$OPERATOR_REPORT" "$OPERATOR_LOG" \
  "$DEVELOPMENT_LOG" "$LOCAL_SAMPLE_LOG" "$STAGED_SAMPLE_LOG" "$PUBLIC_SAMPLE_LOG" \
  "$PUBLIC_CONTRACT"
```

Keep original reports with the release operator. Commit only the counts, source links, status labels and digests. Never include a grant, secret, customer record or raw log. A changed launch state requires a new assessment.
