# Engineering decisions · 28 December 2026

The [previous review](../2026-12-28/decisions.md) covered the first 69 areas through system sizing. Product Pro revisions 13 to 15 extend that record in place. Its first twelve maps remain unchanged. The reviewed application, public example and reader have distinct commit IDs in the [release record](release.json).

## Decisions that changed the product

| Source | Who must decide | What Fabric1 supplies | What reopens the decision |
| --- | --- | --- | --- |
| `a5c293d` | An engineer wants to increase pump capacity. | [Operating limits](../../operating-limits.md) resolves constraints at the installed path and retains the corner that fails first. | A new transfer coefficient, ambient interval, shared stock or controller changes the answer. |
| `d201617` | A technician cannot measure every input continuously. | [Adaptive control](../../measurement-policies.md) finds a decision tree with an explicit error allowance and expiry. | A late observation, change in drift or shorter decision window can invalidate a setting. |
| `c993d47` | Two managers each plan to use the same reserve. | [Joint controls](../../joint-controls.md) optimizes common capacity and checks a proposed allocation or conflict with exact arithmetic. | A projection can hide an incompatible fixed value on a third axis. Recheck every pin. |
| `0f19095` | The desk owner needs a rule based on local evidence. | [Signal planning](../../signal-planning.md) charges for shared information once. [Rounds](../../signal-rounds.md) separate collectors, controllers and independent review. | Another occurrence has its own clock, evidence and decision. A participant or stale reading invalidates approval. |
| `0f19095`, `ee3100f` | The designer expects two stable modes to remain stable during a handoff. | [Fixed dynamics](../../stability.md) checks the coupled equations. [Regime analysis](../../switching.md) finds a growing cycle or checks a bound over permitted transitions. | A new edge, period, reset or use outside the affine model needs another argument. An inconclusive search stays open. |
| `033847a`, `3bc289f`, `68fb723` | Operators face several held steps from one lost connection. | [Connection checks](../../workspace-connections.md) distinguish shared losses, direct holds, downstream waits and service faults. The server checks eligibility before begin. | A previously reserved task loses access. The owner reconciles any earlier attempt before authorizing another. |
| `7f6f8bf` | An administrator needs a small role for two procedures. | [Agent assignments](../../assignments.md) unions their tool requirements and compares the proposed authority with discovery. | Any effect, version, definition, scope, organization or role change requires another comparison. |
| `0a9f54b` | A dispatcher wants independent Workers in two copies of one policy. | [Signal passes](../../signal-passes.md) pin a role to a project, selected tasks, next attempts, clock and budget. A local rehearsal checks interrupted work. | A lost reply keeps the exposure unresolved. Reconcile the original receipt and recheck the remaining window. |

## Evidence and interpretation

- [Implementation index](../../current.json) binds each of 79 areas to a source path, an accountable owner, one or more journeys, a success condition and a reason to stop. A focused passing test may support several areas. Count the file once when aggregating.
- [Changes](../change-scope.json) compares this application to the preceding map commit using a no-renames diff. A direct citation means the source appears in an engineering fact or operation. Supplemental rules assign other files to a regression review. The rules supply no evidence of execution.
- [Captured results](../verification.json) bind every unit file to a successful run. The ordinary connected suite defers one session test. That exact test runs separately with the compiled app, a local Admetos Accounts exchange and disposable Convex data. It exercises grant controls, monitored calls and signed audit downloads. The signer is created in the test process and discarded when the test ends.
- Browser test files are partitioned across the isolated sample, development workspace and signed session. Every tracked browser suite must belong to exactly one partition. The same case names and source locations must pass on all three sample targets. Development uses mock identity and synthetic records. The signed checks cover a local session. Neither establishes public organization access.
- [Product Pro challenges](../../blueprint-audit.json) remove components and recovery paths, break decisions and handoffs and perturb support operations. Detecting a deliberate defect checks the map review procedure. Real-world model validity, service levels and compliance require separate evidence.

## Fleet exercise

The [load test](https://github.com/mosnin/Pipes/blob/0a9f54b05483feb4bd61e27afb3d6d778587eded/tests/unit/cloud-load.test.ts) uses a synthetic project and 32 distinct worker identities. A wave claims tasks concurrently, then submits the corresponding results. Each of the three adapters completed 128 tasks in four waves with zero failed commands. Every final journal contained 257 events and 256 receipts. On each Convex path the test verified 256 commands in batches of at most eight.

| Execution path | Elapsed ms | 95th percentile operation ms | Batches |
| --- | ---: | ---: | ---: |
| In memory | 822 | 169 | Direct writes |
| Convex fixture | 925 | 120 | 32 |
| Local Convex process | 6,285 | 1,264 | 32 |

The second timing column combines claim and result samples, including application scheduling. These measurements describe one development machine running other checks concurrently. They provide a reproducible load shape. Set production objectives in a separate tenant exercise using actual region, network, concurrency and retry settings.

## Release boundary

Only anonymous issuer discovery matched. The public registration lacked `connections:read`. Sign-in mode, event declarations and tool inventory differed. The public declaration advertised 41 tools against 70 in the candidate. Keep production traffic, scheduled Workers and autonomous external actions on hold. The [cutover sequence](../../cutover.md) requires an owner decision and environment-specific checks. Do not put a grant, private key, database password, member details or a raw session report into this review.

## Reproduce

Use a full clone and the pinned Product Pro revision. From the repository root run the checks in [the engineering map](../../ACTIVE.md#reproduce-the-review). Review history remains accessible by checking out the commit that contains the desired snapshot.

To record another review, update the pinned revisions and guide, record new decisions, check out the exact application commit and use these inputs from that checkout. The last argument is the anonymous public comparison. The generator rejects a changed launch state until a reviewer explicitly updates the claim.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py --write --capture \
  "$UNIT_REPORT" "$SESSION_REPORT" "$SESSION_LOG" "$DEVELOPMENT_LOG" \
  "$LOCAL_SAMPLE_LOG" "$STAGED_SAMPLE_LOG" "$PUBLIC_SAMPLE_LOG" "$PUBLIC_CONTRACT"
```

The generator records counts, source links, public status labels and evidence digests. Keep the original files with the release operator. A new digest is an integrity check, never a deployment credential or an approval.
