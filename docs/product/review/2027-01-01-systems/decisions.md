# Engineering decisions · 1 January 2027

Revision 20 extends the [previous review](../2026-12-29-systems/decisions.md) from 98 to 123 product areas. The [release manifest](release.json) distinguishes the application, deployed sample, public guides and Product Pro revision. The [engineering blueprint](../../ACTIVE.md) and [current index](../../current.json) trace each area to source, a test, an owner and a recovery path.

## Rehearse the release

| Application commits | Decision | Where to check | When to reopen |
| --- | --- | --- | --- |
| `7f574d05`, `033062a8`, `fc80a4fd` | Can a component be installed at this boundary? | Check [ports](../../port-contracts.md), [wiring](../../wiring.md), [startup](../../startup.md) and the [feedback path](../../propagation.md). | The caller, unit, neighbor or permitted regime changed. |
| `67fd0a02`, `4dd0f6d7` | Should two teams combine their changes? | Compare the [joint result](../../version-review.md) and [distinct incidents](../../review-agreement.md). | A combined failure appeared, the same case supported two conclusions or a review group was missing. |
| `9ddc0472`, `9a59c62a`, `48b2122b` | Can the shared plant handle another installation? | Calculate [joint demand](../../joint-capacity.md), [shared conditions](../../shared-conditions.md), [measurement coverage](../../measurement-trace.md) and the [smallest overrun](../../capacity-proof.md). | The tested amount, missing-data assumptions, tolerance or unit changed. |
| `8d9d0152`, `bf5079a1`, `96542430` | What may an agent do on this installation? | Check [declared tools](../../installation-coverage.md), a scoped signed request and [usage](../../usage.md) at the admission boundary. | A role, contract, grant, spend limit or period changed. A planned declaration is insufficient for access. |
| `8e56f24e`, `5fd5deed` | Which information is available at each decision? | Compare [delayed reports](../../reporting-delay.md) and [linked clocks](../../system-clocks.md). | A signal is late, two visible histories coincide or the rate conversion changes the outcome. |
| `458c95aa`, `85cbbdfa`, `7c20beab` | Can a controller change be retained? | Review [sensitivity](../../sensitivity.md), [two time steps](../../design-tuning.md) and [interacting disturbances](../../stress-grid.md). | A new limit fails, an independent case returns a failure, a mode grows or coverage cannot be established. |
| `4bffdf19`, `8f41c3cc` | Should the operator act now or wait? | Check [continuous limits](../../continuous-limits.md) and the [operating rule](../../operating-policy.md) against every condition. | An observation was substituted, a wait budget shrank, a control changed or a proposed setting lacks a bound. |
| `48a46fff` | Can a reviewer safely resume after an interrupted download? | Reopen the selected view after a failed analysis or catalog request. | A revision changed, the original state was lost or an unrequested analysis loaded. |

## Verification and limits

- Product Pro checked the previous and current maps, including the edges, decisions and evidence required to recover each journey. The [audit](../../blueprint-audit.json) caught 509 intentional defects. The [change review](../change-scope.json) covers 767 paths with 160 direct citations and 607 supplemental assignments. A supplemental assignment identifies the review to perform. It is separate from a passing test.
- The [verification record](../verification.json) counts each source test once. The signed harness runs under an ordinary account and an operator fixture, separately from the local suite. Development tests use a disposable provider and a mock account. Browser test identities must match on the compiled sample, the reviewed staging build and the deployed public build.
- In this environment the first full run overlapped browser builds and hit one-second local Convex execution limits. The final evidence identifies the suites rerun separately against the same source. Replaying both affected files on one provider core still missed the seven-reader lease assertion. With three provider cores, the same 21 tests passed without increasing deadlines or changing the workload. Treat single-core bursts as a capacity risk. Load-test the target deployment before admitting parallel workers. Four development browser cases timed out while routes were compiling. All 11 cases passed with a clean disposable store after compilation. These results are functional checks. They cannot establish a production latency or throughput guarantee.
- The sample and guides were first published at [091a9c6](https://github.com/mosnin/zeroindex-theme/commit/091a9c63f7d7051678e7c85a09a09ea0f6aeec9b). All four regional model checks on staging reached the expected counts but detected a TypeScript fallback. The browser applies the document policy and HTTP policy together. The host had blocked WebAssembly. [822d72a](https://github.com/mosnin/zeroindex-theme/commit/822d72a078097190e8faad4e63466120ad5e2362) scoped the response policy to the lab and its pinned chunks. The general site policy is unchanged. Checks covered the main page, a module worker and every immutable file on both hosts. The reviewed HTML and application modules are identical across those releases.
- The sample runs span that header change. Two staging retries each stalled once on the static default model before the requested view became usable. Retest the route with a fresh session if a script stalls. The public run reached the Pion implementation at all four widths. The final staging evidence requires every case from the failed spec to pass together.
- The merge-access case refuses writes on a static sample. It passed in the signed harness and counts once in that suite. An extra development replay timed out while dependencies compiled, then passed after startup. It checked denied requests, persisted history, private replies and idempotent replay. This duplicate exercise is excluded from the 11 distinct development cases.
- The production package check found 249 routes, 2,168 traced files and all 110 skills. No route or file was missing. The public build matched 168 guides and 186 script and style files.
- Wrangler 4.177.0 compiled all 11 configurations in `workers` and the memory gateway under `cloudflare` from a full archive of the reviewed revision. A partial archive skipped the integration modules and failed four builds. Include `integrations/fabric1` in the build context. The largest compressed module was 147.24 KiB. Local dry runs check packaging only. No Worker was deployed and no production event was sent.
- The public issuer and product identity match. Registration still lacks `connections:read`. Sign-in mode, published events, object declarations and tool inventory differ. The public manifest lists 41 tools. The reviewed candidate lists 73. Keep organization traffic, scheduled Workers, autonomous external actions and continuous projections on hold until the [cutover checks](../../cutover.md) pass for the intended organization.

## Reproduce

Run `python3 -B scripts/test-record-product.py` for isolated checks of the evidence parser. Start with the [engineering blueprint](../../ACTIVE.md#reproduce-the-review). To capture a new release, check out the exact application revision. Keep the reviewed generator, guide and decisions alongside it. Supply the three complete browser runs, signed fixtures and contract comparison.

```sh
PRODUCT_PRO=/path/to/product-pro python3 -B scripts/record-product.py --write --capture \
  "$UNIT_REPORT" "$SESSION_REPORT" "$SESSION_LOG" "$OPERATOR_REPORT" "$OPERATOR_LOG" \
  "$DEVELOPMENT_LOG" "$LOCAL_SAMPLE_LOG" "$STAGED_SAMPLE_LOG" "$PUBLIC_SAMPLE_LOG" \
  "$PUBLIC_CONTRACT" "$RECHECK_JSON"
```

Omit the last argument when the first test run is clean. If any tests failed, retain the original report and run every affected file in full in isolation on the identical revision. The repeat report must include all original test names in those files in order, with every test passing and no extra files. The record retains counts for both the initial failures and the repeated suites. A repeat cannot recover a missing, incomplete or changed source file. Investigate persistent failures before continuing.

A sample log can also be a directory of complete Playwright logs, one per shard. A spec must belong to exactly one shard. Build, staging and public runs must contain the same cases, and all browser specs must be accounted for.

The signed harness runs `tests/e2e/merge-access.spec.ts` against a disposable installation. Keep that case out of static test lists. If the built-in guard skips it in a sample log, capture requires the identical case in the signed result. It never contributes to the sample count. Use a directory of complete logs for separate development runs.

If a hosted spec fails, preserve the original log. Rerun every case in each failed spec against the same compiled application after correcting the host. Save the complete, successful run next to the failing log with `.recheck` appended, for example `regional.log.recheck`. Keep case names and source locations unchanged. The capture checks file membership, counts and case identity. It records the original failures and the scope of every repeat, counting each case once. Signed and development logs must pass in full.

Only commit public links, evidence counts, verdicts and digests. Keep all credentials, customer records, signed requests, traces and raw test logs outside the release archive.
