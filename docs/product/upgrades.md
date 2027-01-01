# Review a component change

[Open the research council](https://docs.admetos.si/pipes/lab#/systems?network=research&impact=1). This sample lives in one browser tab. It cannot change an organization's releases.

The council has independent streams for efficacy and feasibility. Both reuse a two-team review panel. Suppose only the replication team in the efficacy stream needs an extra conflict check. Choose `effect.review.replica` and **Evidence review with conflict check**. The proposed root grows from 28 to 29 tasks. Three additional results could reach the new check indirectly. The check does not send its own result back across the existing boundary.

## Read the change before saving

1. On a reusable release, **Where used** shows pinned occurrences, including descendants. Select a path on the outermost parent to include its full context. A local review on a smaller parent cannot see consumers outside it. The index includes up to 50 containing versions. Earlier releases without an index use a bounded fallback across 151 recent version summaries and at most 12 full plans. A partial list is insufficient evidence that a component is unused.
2. In **Change impact**, choose one instance and a published replacement. The tree includes the parent that will be drafted and projections for its ancestors. A projection cannot run. Other copies of the same release stay pinned.
3. **Results** compares pairs of tasks on opposite sides of the selected boundary. A direct pair exchanges a result. An indirect route can carry information if workers pass it along. The analysis excludes waits and inactive tasks. Automatic merges forward the winning result. A field rule reads its named source or the common project input. Content, intent, outside tools and role-based access to other workspace views need separate review.
4. Check changes to performers and branch conditions. Two route examples are compatible when every decision present on both with the same options makes the same choice. Choices without matching options are free. This conservative comparison can report both broader and narrower access if a task moved from one branch to another. A matching label says nothing about how a real worker will decide or what a changed threshold means. Inspect revised tasks and test the decisions.
5. **Ports** tracks selected inputs and outputs by path and local task ID, even after compiler renumbering. New ports remain excluded from existing result links. They can still affect completion time. A missing selected port, adapted recipe, incompatible workflow pin or unpublished dependency stops the upgrade. Reconnect deliberately in the composer. Inspect removed approvals and new external actions.
6. **Simulation** compares the root plans on 96 scheduling scenarios each. Resource estimates include retries on all feasible paths. These do not measure answer quality. Use independent answer tests and appropriate human review before a production release.

## Release one level at a time

**Draft and evaluate** creates only the nearest parent and tests it on 128 fresh scenarios. A person can publish that version after reviewing the evidence. **Continue to parent** opens a new comparison using the newly published parent as the proposed component. In the sample, review the panel, stream and council in that order. **Earlier decisions** links each previous release and evaluation. Confirm the other three instances keep the original component. Nothing retargets a running project.

The server binds a review to the path, proposed versions, revisions of the inspected tree and compilation. It checks permissions and revision guards at commit. A conflicting release, a retired nested dependency or a changed membership can stop the operation. Reload the review and inspect the current evidence. Do not transplant the review ID to a different path.

## Compact agent protocol

Use `get_system` with the following arguments, substituting a workspace version. Page with `next` as `offset`. Request one inspection at a time.

```json
{"version":"CHILD","usages":true,"limit":4}
```

Then inspect one change on the chosen root. Review every flagged pair, any excluded ports, funding and approvals. The compact response includes counts and examples. Use the full UI for the port list and published decisions.

```json
{"version":"ROOT","impact":{"path":"effect.review.replica","replacement":"PUBLISHED"}}
```

Only a writer with authorization to draft should call `draft_system`. Copy the review from `origin.review`. Retrieve the returned report through `get_evaluation`.

```json
{"upgrade":{"root":"ROOT","path":"effect.review.replica","replacement":"PUBLISHED","review":"REVIEW"}}
```

Wait for human publication. Continue with `effect.review` and the published panel as replacement, then `effect` and the published stream. The [nest-systems skill](../../src/skills/nest-systems/SKILL.md) summarizes this sequence. In Admetos use the `pipes_` tool names through `admetos_call`.

## Reproduce the check

Run `node scripts/verify-upgrade.mjs`. The [recorded study](review/upgrades.json) covers 27 arrangements of missing, wait and result links, 81 replacements and every combination of decisions across three copies of a branching component. Workers propagate provenance through the actual project scheduler. The comparison checks every cross-boundary pair, its directness and route count against received inputs. It also projects a 128-task system through 16 nested levels twice. This is synthetic correctness evidence. It does not establish production throughput or confidentiality.
