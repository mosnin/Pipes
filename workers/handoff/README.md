# Private handoff observer

Deploy the reader and observer into an approved Cloudflare account per workspace. These examples have no public routes, preview URLs, active dispatch, secret defaults or payload logging. The private trigger, storage roles, operator and source system belong to your organization. Do not enable dispatch until the exact project release and a monitored test in that workspace have passed.

## Isolate the components

1. Give the source producer write-once access to the record bucket. Authenticate each producer, validate its measurement process and retain original evidence outside the Worker. Use a bucket lock or enforce conditional creation and retention with an isolated writer. The reader receives a service binding to this bucket and no application credentials.
2. Create an approval bucket controlled by a trusted operator and a separate journal shared by all observers serving that workspace. The journal is a security boundary. Deny administrative access to the trigger and record producer. Retain locks and receipts beyond every retry, lease, approval, investigation and backup restoration window. Never clear a lock to retry a report. A bucket binding itself can allow both reads and writes. Use separate accounts or a storage proxy where provider-level separation is required.
3. Replace all example names with tenant-specific values. Use [wrangler.records.jsonc](wrangler.records.jsonc) for the record service, with `SOURCE` on the record bucket. Use [wrangler.observer.jsonc](wrangler.observer.jsonc) for each private observer, with `RECORDS` pointing to the reader, `APPROVALS` and `JOURNAL` on the exact workspace buckets. Use a separate service principal for every independent seat. Use separate approval stores for principals with different trust or job scope.
4. Give only your authorized orchestrator a service binding to the observer. Install a distinct random `DISPATCH_SECRET` of 32 to 256 printable, non-space ASCII characters via the secrets manager. Authenticate the orchestrator before it can access the binding. Rate-limit requests and unexpected references. Do not expose the Workers on the public Internet.
5. For an Admetos workspace set `FABRIC_MCP_URL` to the approved organization URL and bind `CREDENTIALS` to an internal service that returns a short-lived access token and a covering mandate. Use the trusted [identity contract](../fleet/transport.ts). A fixed mandate ID can be pinned with `FABRIC_MANDATE_ID`. For a direct Fabric1 installation use the HTTPS MCP endpoint and a dedicated expiring MCP-only `FABRIC_WORKER_TOKEN` with only `work_project` and `runs:write`. Do not give it workspace read or publication access. Treat the grant as a sensitive project-write key.
6. Set `MAX_OBSERVER_MICROS` and `TASK_COST_MICROS` as integer decimal strings. Values are in millionths of a US dollar. The order cap cannot exceed the deployment limit. The fixed task cost cannot exceed the order cap. A server-side claim checks the project, version, study, installation review, named task, attempt, remaining budget and absolute claim deadline. The private runner also checks the seat, model clock, cost and record identity.

## Check the bundles

Run from the repository root with the locked dependencies and an approved Wrangler installation. These commands create temporary local builds. They do not create resources or change an account.

```bash
set -eu
dir=$(mktemp -d)
for name in records observer
do
  wrangler deploy --config "workers/handoff/wrangler.$name.jsonc" --dry-run --outdir "$dir/edge-$name"
done
export FABRIC1_EDGE_BUNDLES="$dir/edge"
export FABRIC1_WRANGLER_HOME=/absolute/path/to/package/that/installed/wrangler
node node_modules/vitest/vitest.mjs run tests/unit/observation-order.test.ts --testTimeout=40000
```

The workerd test uses local R2, a real service binding and a simulated upstream. It attempts dispatch before approval, before evidence and from 12 concurrent requests. One report response is intentionally lost. Recheck the suite against the installed Workers and a disposable project in your own workspace. Only enable `ALLOW_OBSERVATIONS` with the literal string `true` after review.

## Dispatch and recover

- Select **Observers** in a running [handoff project](../../docs/product/handoff-observers.md). Inspect the job, version, location, study, clock, units, attempt, reviewer independence, maximum charge and expiry. Use **Save order**. Require the operator to check a trusted application source, the exact file and the workspace. A checksum alone is never approval.
- The operator stores the compact workspace order under `approved/<reference>.json`. Replacing or withdrawing approval before the Worker’s final check prevents dispatch. Approval withdrawal does not cancel an in-flight claim. Pause the project and revoke the affected identity immediately if access has changed.
- The independent record producer uses **Save lookup** and creates `records/<project>/<task>/<attempt>.json` once in the source bucket. Follow the [record contract](../../docs/product/handoff-observers.md). The file must contain the exact subject. Keep both files below 8 KiB. The reader rejects extra fields. It can provide an authentic disagreement. Never adjust observations to pass a model check.
- From the trusted private binding, send POST to `/v1/dispatch` with the dispatch bearer secret and a JSON object containing only `reference`. Use POST `/v1/status` with the same body to inspect a receipt. Neither operation accepts a destination, a model instruction or a caller-provided observation. Never put a secret in a URL or a model prompt.
- A missing record yields `await_record` before a claim. The runner checks the pinned tool contract and rechecks approval and time before opening `starts/<project>/<task>/<attempt>.json` with conditional creation. The start entry binds the file reference and record fingerprint. It is retained even if a reply is lost. Another reference for that attempt cannot release it. After a complete operation use `receipts/<reference>.json`.
- A recorded or stopped job has a confirmed cost. Review `check`, `check_pending`, a journal error or a transport failure against the authoritative project and protected journal. Keep the reserve until resolved. Never open a second attempt on an uncertain reply. The service controls retry eligibility and can charge the cap on lease expiry.
- Run the configured Admetos monitoring checks for claim, report, duplicate, hold and refusal. Correlate private receipts with ledger events under restricted operator access. Track counts, held amounts, timeout rate and age of unresolved starts. Exclude requests, job paths, raw readings, evidence locators, credentials and actor identifiers from general logs. Define an on-call owner, thresholds, retention, restoration checks and a revocation exercise before rollout.

To pause new work set `ALLOW_OBSERVATIONS` to `false`, remove trigger access and pause the project. Keep status reads available to the authorized operator. Drain and reconcile leases, revoke credentials and retain original evidence before replacing any deployment. Restore a prior release only with its matching tool schema, tested reader and intact journal.
