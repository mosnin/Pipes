# Inspect document timeouts

Open **Release review → Document recovery** at `/admin/release`. Use a verified Admetos account on the internal operator allowlist. A workspace owner, worker token or ordinary signed-in member cannot inspect installation counters.

The table tracks a small set of Convex document calls in one application server instance. A busy server can serve several workspaces. Refresh can reach a different instance, and a restart begins a new interval. The time shown above the table is the beginning of this counter set. The activity date filter does not apply. A local file store makes no Convex document attempts.

## Read the counters

| Field | What to check |
| --- | --- |
| Timed out | An eligible first attempt returned a recognized function execution timeout. |
| Sent again | The original call was sent one more time after a short delay. |
| Success replies | The second response contained a small, explicit function success. Check the application decision separately. A stale revision can return a successful reply that says the change was refused. |
| Unconfirmed | The second request failed, the reply exceeded the inspection limit or its outcome could not be classified. Look up the project or receipt before acting. |
| Over budget | No retry allowance remained. The caller received the first error. Check demand, batch size and provider latency. |
| Cancelled | A caller abandoned the request before a retry was sent. |

A request in backoff or awaiting a reply can appear in an earlier count before its outcome arrives. Read and write columns share an allowance of four retries. Each ten small, successful **first** replies restores one retry up to that ceiling. A retry cannot earn another retry. Each instance enforces its own allowance. A fleet-wide bound would also require admission control across servers.

## What qualifies

Only the server-side document calls `get`, `recent`, `byCreation`, `list`, `findWork`, `releaseHeaders`, `compareDecision`, `screenStatus`, `commit` and `applyProject` qualify. The last two are transactional mutations. The wrapper checks that the SDK path matches its endpoint, and that Convex explicitly reports a function execution timeout. HTTP 200 can contain a failed function. The SDK also supports 560. Inspection stops after 4,096 bytes. Invalid JSON, redacted server errors, application data, redirects, other status codes and network errors are never enough to retry.

When the provider reports a thrown mutation, Convex rolls the transaction back. After a random 25 to 125 ms delay the client can submit the identical body once. The original revision, authority, lease, idempotency receipt and other guards still apply. Another client may win during that delay. A read may see a newer version. Recheck the decision and the version you received.

If the reply to a write is lost, it **may have committed**. Retrieve the receipt or reload the project with the same authorized identity. Follow the recovery procedure for that action. Creating a new action identifier to force progress can duplicate an external effect.

The `screenStatus` query checks the caller and returns a compact group status in one snapshot. Each repeat checks access again. An ordinary document `put` lacks a revision guard. Repeating a delayed write could overwrite a newer value, even after a known rollback. The recovery policy excludes that path. See [coordinating a design search](distributed-search.md#when-several-servers-pick-the-same-group).

## Operations and privacy

- Use the private, uncached `GET /api/admin/release` response for a point-in-time operator check. The `storageRecovery` block has the start time, allowance and outcome counts. It retains no user identities, workspace identifiers, request IDs, command bodies, addresses or sample errors.
- These ephemeral counters stay off the workspace export, public lab, agent catalog and Admetos event bus. Use the [monitoring procedure](monitoring.md) for persisted workspace service intervals. A quiet table alone cannot establish provider health. Review the provider's own latency and timeout reports before increasing load.
- A rising over-budget count is a reason to reduce concurrency, split large units of work or investigate slow functions. Reconcile unfinished receipts before resuming any dispatch that can have external effects.

## Verify on an isolated server

`tests/unit/document-recovery.test.ts` exercises the real SDK wire format with simulated responses and a burst of 128 timeouts. Four retries are sent and 124 are held. `tests/unit/document-recovery-convex.test.ts` requires the explicit local load flag and a disposable loopback Convex deployment. It checks a competing revision and a committed write whose reply is lost.

The signed browser suite uses the repository's local Admetos Accounts fixture. Enable `FABRIC1_OPERATOR_CHECK=local` only in that disposable environment to test the operator view with an injected function timeout. Run the ordinary signed suite as well to verify access denial. Use the [installation checklist](cutover.md) before connecting a real tenant.

The policy follows [Convex transaction guarantees](https://docs.convex.dev/functions/mutation-functions#transactions), the [Convex response format](https://github.com/convex/convex-backend/blob/4a4efc084a6d42b75f43127bdf138a03dc7bb323/crates/local_backend/src/public_api.rs#L132) and the [Google SRE guidance on retry budgets](https://sre.google/sre-book/handling-overload/). The sizes, delay and budget are Fabric1 settings in [recovery.ts](../../src/lib/convex/recovery.ts).
