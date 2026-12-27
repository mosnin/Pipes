# Release decisions · 27 December 2026

[Blueprint](../../ACTIVE.md) · [Release manifest](release.json) · [Area index](../../current.json) · [Branch and research notes](../../evidence.md)

This is an engineering review of changes since [revision 3](https://github.com/mosnin/Pipes/tree/88f079db8059844064a5842f092f9744f1389d0e/docs/product). Its recorded digest is `2bc8b039c717efd7c7b68b4ecfbf833f7a24842ae7a13fa73373ffa6f939f682`. The original owner decision was pending. It remains pending. The comparison adds area, horizon and requirement labels to an in-memory copy of the older index. The original record is preserved.

The request started with a dark editor and a compact workspace. A system made of large workflow nodes failed to communicate the structure of an organization, an engine or a research program. The revised approach separates reusable definitions, local occurrences, changes over time, review and authority to act. The table records design judgments and their failure conditions. It makes no claims about customer adoption.

## What changed

| Source anchors | Person and earlier burden | Decision and owner | What must survive and when to reopen |
| --- | --- | --- | --- |
| `9ea8e9d`, `7bfede4`, `569a0f4` | A member could not tell whether a previous login carried into another organization. | Accounts owns sign-in. Fabric1 resolves membership at use, binds grants to that membership and lets an operator stage a reviewed [move](../../cutover.md). | Preserve existing workflow IDs. Stop if a removed member, prior identity or stale tab can act in the new organization. |
| `763652e`, `e932696`, `885d9ee` | An operator traversed separate editors to return to a recent run. | The Fabric1 shell keeps search, the workspace switcher, settings and recent activity in reach. The public sample uses a separate data store. | Keep table and graph edits interchangeable. Reopen on a lost edit, cross-tab leak or clipped phone control. |
| `5546f9d`, `095e45d`, `d27b09e` | Agent clients had to infer which operation served a job. | Fabric1 exposes routes, skills, tool aliases and stop conditions through a [common index](../../current.json) and a grant-aware client kit. | Preserve direct names and gateway aliases. Reopen when an area loses its path, scope or guide. |
| `a845fe8`, `a7254cc`, `ecc435f` | A team copied an entire procedure for each department and could count shared costs twice. | Fabric1 expands versioned children into [instance paths](../../nested-execution.md) with separate waiting, result transfer and [cost checks](../../route-limits.md). | Keep old versions reproducible. Reopen if a private result escapes, a shared item is billed twice or independent resource checks disagree. |
| `f58cd8f`, `e010163`, `1e2e5bf` | A support lead paid for repeated categorical decisions that existing fields could resolve. | Fabric1 accepts bounded [routes](../../routing.md), explicit joins and [field rules](../../field-rules.md) tested on held-out cases. | Retain ambiguous cases for review. Reopen if a branch bypasses a gate or the fresh-case result reverses. |
| `4a0956a`, `fdf2adc`, `7069bd2` | A fleet lead had little warning of queue collisions and retries during bursts. | Fabric1 checks claims and receipts atomically. The operator reviews [capacity](../../capacity.md) and configures any external read-only worker. | A duplicate receipt must not repeat an effect. Reopen on late completions, resource overruns or an unacceptable queue tail. |
| `8028264`, `e0d1626`, `cf0472a` | Scheduled work could outlive the reason for its approval. | Fabric1 bounds standing objectives, validates the trigger sponsor at start and limits [test grants](../../test-access.md) by time, count and version. | Preserve one receipt per scheduled start. Stop on withdrawal, expired review or uncertain effects. |
| `1d90422`, `d6aba96`, `e8a42b7` | An evaluator could mistake successful dispatch for a correct answer. | Fabric1 records answer grades, repeated [votes](../../voting.md), observed outcomes and proposals for [schedule replay](../../schedule-replay.md). | Preserve the original answer and cost. Reject improvements supported only by selection data. |
| `87b6a51`, `3268948`, `e060688` | A process owner retyped a checklist and could lose a human decision in transit. | A receiving owner reviews a new [procedure](../../procedures.md) or [system file](../../system-files.md). A separate grant shares [task references](../../directory.md). | Keep local bindings private. Reopen on an omitted checkpoint, unresolved reference or failed withdrawal. |
| `2d69540`, `4c42b92`, `61a4cb3` | Operations could see an effect without knowing whether its event arrived. | Fabric1 records bounded traces, delivery attempts and [signed audit exports](../../audit.md). The event receiver owns acknowledgment. | Distinguish local commit from delivery. Reopen on an unresolved receipt, a broken signature chain or unexpected payload. |
| `fe1900b`, `4086403`, `08b95d0` | Engineers could draw dependencies but could not test a feedback mechanism or a deadlock. | The [studio](../../studio.md) owns nested stocks, delays, [joint states](../../state-machines.md) and [event scenarios](../../scenarios.md). | Preserve local occurrences and the common clock. A missed constraint, truncated search or changed time-step verdict needs investigation. |
| `fb7c145`, `c817f64`, `b04c04a` | Designers assessed one breakdown or one design at a time. | Compare recurring loss, [shared causes](../../reliability.md), interventions and [architecture alternatives](../../architectures.md) under common budgets. | Report unsearched cases. Reopen on a missed common cause or failure under reserved conditions. |
| `68bde33`, `dc796ae`, `703698a` | A reviewer could inherit an apparently strong model with no independent test. | Fabric1 links immutable [studies](../../study-history.md), resolution checks, [calibration](../../calibration.md) and [independent review](../../study-review.md). The tracking operator imports selected evidence. | Keep inconclusive results. Reopen if replay diverges, duplicated evidence changes a conclusion or withheld traces fail. |
| `6b87b70`, `8ade1e9` | An analyst paid for a complete panel even when one observation ruled out most models. | A [measurement policy](../../decisions.md) chooses the next observation. The evidence owner verifies original trials before a [project](../../measurement-projects.md) returns one finding. | Compare with the fixed panel. Stop on an unexplained reading, mismatched condition, repeated trial or rejected review. |

## Evidence and alternatives

The direct workflow editor remains the shortest path for a single repeatable job. Use pinned composition for independent teams. Use measurement planning when uncertainty changes the next useful action. Compare the three on time to first trustworthy answer, repeated work, held-out error, review burden and total cost. Reject an optimization that removes a required boundary.

[Local and browser results](../verification.json) cover the reviewed build. In [4,096 synthetic projects](../measurement-projects.json), 566 denials produced no released result. Of the accepted projects, 1,752 waited without consuming the child output and 1,778 forwarded it. No simulated receipt disagreed with the independent calculation. These counts describe the selected fixtures and budgets.

The [range report](../change-scope.json) covers all changed and removed files. Supplemental assignments can overlap. Reviewers still need to inspect the actual diff for policy, environment and deployment changes. The [challenge audit](../../blueprint-audit.json) concerns the structure and completeness of the map. Business value, customer comprehension and service-level targets remain unmeasured in production.

## Refresh procedure

1. Pin the application, preview, guide and Product Pro revisions in the generator. Review route, schema, grant, effect and ownership changes. Keep the prior dated manifest available through its immutable Git revision. Add any missing source, evidence or journey assignments.
2. Run the full suite with local provider and contract fixtures. Capture Vitest JSON, the staged and public Playwright logs and the public deployment check as separate private files. Verify that they refer to the same build. Use the public deployment report only for declared contracts.
3. Run the command below with private local report paths. Inspect the summarized output and the new decision record. Repeat the [independent checks](../../ACTIVE.md#reproduce-the-review). A changed deployment observation requires a new review. Never copy raw logs into the repository.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py --write --capture \
  "$VITEST_REPORT" "$STAGED_REPORT" "$PUBLIC_REPORT" "$PUBLIC_CONTRACTS"
```
