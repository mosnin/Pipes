# Private signal Workers

[Operator guide](../../docs/product/signal-passes.md) · [Runner](../../src/domain/cloud/signals/execute-pass.ts) · [Agent procedure](../../src/skills/dispatch-signal-pass/SKILL.md)

A collector obtains a post-claim reading. A controller checks a command against its independent rule table. A human releases a model summary. No role can actuate equipment here. The shipped configurations have no public route and disable new work. The sample lab cannot call these Workers.

## Provision one organization

Give each organization dedicated Worker names, separate storage, grants, log access, retention and rotation. Treat configuration changes as production access changes. Verify the actual account, environment, app installation, instrument source and evidence retention with two people before use. Replace the example names in each configuration. Do not attach a route, preview URL, schedule or public bucket.

| Configuration | Bindings | Function |
| --- | --- | --- |
| [Instrument reader](wrangler.instruments.jsonc) | INSTRUMENTS | Read one ticket from the private instrument store. No Fabric1 or gateway credential. |
| [Collector](wrangler.collector.jsonc) | APPROVALS, JOURNAL, ACQUISITION | Inspect collector approvals and read through the service binding. |
| [Controller](wrangler.controller.jsonc) | Separate APPROVALS and JOURNAL | Check only the approved local rules. No acquisition binding. |

Use a separate approval principal for each side and read-only operator access to retained evidence. Scope storage credentials to the intended buckets and environment. These scripts use only get on the approvals and instrument stores. An R2 binding itself can grant broader access. Restrict who can deploy code, change bindings or write objects. Protect journal keys from overwrite and deletion for the approved retention period. Keep audit copies in storage governed by your organization. Do not rely on object version strings as an archive.

### Configure identities

- Set FABRIC_MCP_URL to the operator-verified HTTPS endpoint for the intended workspace. For direct Fabric1 issue an MCP-only token with just `work_project` and `runs:write`. Confirm it is accepted with a one-tool listing, denied on an unrelated tool and denied on REST. Raw possession of the token can authorize operations beyond the pass. Never send it to a trigger caller.
- On Admetos use the configured organization endpoint and a mandate. Use a private CREDENTIALS binding for short-lived credentials. Its fixed POST to `https://identity.internal/token` must return an object with `access_token` and, for Admetos, `mandate`. A matching FABRIC_MANDATE_ID can pin the mandate. Only the credential service should receive long-lived issuer secrets. For a direct deployment without that binding provision FABRIC_WORKER_TOKEN through the Worker secret manager.
- Give each Worker a separate random DISPATCH_SECRET of 32 to 256 printable, non-space ASCII characters through the secret manager. Require a private, authenticated upstream service with request throttling and its own authorization log. This bearer alone allows the holder to request dispatch or status for known references. It does not identify an individual.
- Set MAX_PASS_MICROS to the maximum sum of assigned task limits for one pass. Set TASK_COST_MICROS to the agreed charge per recorded task. Both are nonnegative integer strings in millionths of a dollar. The latter cannot exceed any individual task limit. This is an operator price, separate from measured Cloudflare, instrument and account costs. Enforce project and organization budgets separately.
- Confirm the Worker name, SIGNAL_ROLE, binding list and account. Use different Admetos identities for the two roles and an independent human reviewer. Keep ALLOW_SIGNAL_PASSES false until validation is complete.

### Build and check

From a clean checkout with the locked dependencies and an approved Wrangler installation, bundle into an isolated temporary directory. Run tests without live account credentials. The optional integration check below uses Miniflare supplied with Wrangler.

```sh
set -eu
umask 077
output=$(mktemp -d)
for role in instruments collector controller
do
  wrangler deploy --dry-run --config "workers/signals/wrangler.$role.jsonc" --outdir "$output/check-$role"
done
FABRIC1_EDGE_BUNDLES="$output/check" FABRIC1_WRANGLER_HOME="$WRANGLER_PACKAGE_ROOT" \
  node node_modules/vitest/vitest.mjs run tests/unit/signal-pass.test.ts
```

Set WRANGLER_PACKAGE_ROOT to the directory whose node_modules supplies Miniflare. Confirm the test named “runs both compiled roles in workerd” ran. This exercises the real compiled modules, local R2, conditional writes and service bindings. The only outgoing service is an in-process test transport. Test [the application route and Convex](../../tests/unit/signal-pass-convex.test.ts) separately. In the actual workspace verify the intended identity through the private issuer, then confirm its Admetos scopes, mandate, deployment, audit and monitoring paths. A local pass is insufficient for rollout.

Deploy the guarded application and database together. Then release the instrument reader and the two roles with dispatch disabled. Start with one synthetic project after approval and inspect the first read, review and replay. Never connect a demonstration source to an operational project.

## Enter an approved pass

1. In Projects → Signals → Worker pass, select one role and eligible tasks. Rehearse. Export pass gives `{reference,pass}`. Passes expire no later than 15 minutes after preparation and can expire earlier. A file from the public lab is marked sample. Do not convert samples into workspace passes.
2. Inspect the actual workspace, project, published version, review ID, policy, role, paths, units, limits, attempt numbers, source and controller rules against the approved change. Separate duties and confirm that any operator can see all the assigned paths. A hash binds the file contents and cannot establish the author's identity or intent.
3. Under the approved operator's authority, place only that file at `approved/<reference>.json` in the role's APPROVALS bucket. Keep the original bytes under 192 KiB. Store the approval principal, exact file, Worker build and mandate in the change record. Replacing the object during preflight stops dispatch when the version change is observed. Withdrawal after the start does not cancel ongoing work.
4. An internal caller posts `{"reference":"fsp_…"}` as JSON to `/v1/dispatch` with its separate bearer. Use `/v1/status` for recovery. No task, URL, command, secret, body text or override is accepted. Read the response body even on HTTP 200. A stored response has `x-fabric1-replay` equal to 1.
5. The first invocation to create `starts/<reference>.json` holds the pass. Calls can overlap. The server checks the guard and current authority at claim. Check `evidence/pass.<digest>.<zero-based-index>.json` and `receipts/<reference>.json` against the project ledger. A stamp records a local check before reporting. It cannot prove the report succeeded.

## External observation

One trusted producer supplies the actual reading at `samples/<project>/<task>/<attempt>.json`. Use the same project, task, next attempt, expected policy, path and units as the reviewed collector pass. The instrument service never launches a measurement command. Arrange a continuously updated source or a separate authorized producer that observes the claim. Keep an immutable copy of the source record with the actual object version for audit. Protect all private data according to local policy.

```json
{
  "format": "fabric1.instrument.v1",
  "ticket": "prj_00000000000000000000000000000000.sample1.1",
  "expected": "frc_0000000000000000000000000000000000000000000000000000000000000000",
  "path": "shift",
  "timeUnit": "hour",
  "unit": "case/hour",
  "atMs": 1798463190000,
  "value": 1.25
}
```

Identifiers and timestamp above are placeholders. Supply a numeric Unix millisecond time from the trusted instrument. The reading must have been taken at or after the claim, within the stated error bounds and before receipt. A source clock ahead of the service will fail validation. Requests are limited to 8 KiB. The private reader tries at most five lookups at 0, 200, 700, 1,600 and 3,000 ms plus storage latency. An absent or pre-claim sample can be followed by a newer one. A wrong ticket, policy, unit, path or malformed record stops the read. No reading is synthesized. Only the project reporting request carries the value back to Fabric1. The journal keeps an evidence reference and the instrument object version.

## Capacity and recovery

Each invocation handles one pass for a single role, at most 32 tasks, concurrency at most four. A task lease is 60 seconds or less. A successful first attempt normally uses two work calls. Only a dropped or unavailable report can be sent one more time. Direct discovery or the gateway description takes an additional request. Credential sourcing, R2 operations, instrument calls, denial, concurrent checks and audits add separate costs. Verify account subrequest limits and timeout budgets before authorizing a large pass. Split tasks into smaller passes with disjoint task lists when needed.

- **Complete** means all required report acknowledgements were verified. Compare the matching receipt with the current project. A separate person decides on the summary.
- **Partial** means one or more requested claims returned idle or busy. No automatic reissue. Inspect capacity, attempts, role separation and the remaining window.
- **Stopped** means one or more attempts need inspection or were never started. Check every reported and unresolved row. A lost response may hide a successful charge. A lease can remain open until it expires. Submit a newly reviewed pass only after reconciling the earlier record.
- **Check pending** means the start was recorded without a final receipt. Wait for in-flight work and check again. A crash or journal failure may leave a permanent hold. Compare private stamps with the authoritative ledger. Never delete or overwrite a start marker to retry.
- **Disable** new work by setting ALLOW_SIGNAL_PASSES false, restricting upstream callers and withdrawing approval. Stop further calls by revoking the Worker grant or mandate and pausing the project. In-flight work can still return receipts. Review the actual outcome. Rotate affected credentials, retain the journal and reconcile any open lease. Status remains available to an authorized caller with a retained receipt.
