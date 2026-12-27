# Operate a turn project at the edge

Use [the project guide](../../docs/product/turn-projects.md) to reproduce a dispatch policy before connecting a worker. Each deployment serves one workspace and one role. Both roles are read-only performers. Their only application writes are leases, project sync and receipts through the authorized MCP endpoint. Neither can approve, run equipment or call a model.

## Provision

1. Use a private bucket dedicated to the authorized workspace. The trusted intake source places one request object in it per outside or fixed task. Give access only to operators who need it. Use service-side controls for object history, retention and separation of write authority. The default R2 binding is capable of writes. This implementation invokes only get. Review the deployed bundle and account grants.
2. Copy [the intake configuration](wrangler.intake.jsonc) and [the dispatcher configuration](wrangler.dispatch.jsonc) to operator-controlled deployment settings. Set unique service names and the correct intake bucket. Never bind a request bucket to the dispatcher. Leave workers.dev, preview URLs and invocation logs disabled.
3. Provision separate Admetos agent identities with only runs read and write capabilities. Follow the [fleet guide](README.md) for the endpoint, grant exchange, optional mandate, dispatch secret, revocation and scheduling. Keep credentials in the operator secret store. Leave model keys, model names, PERFORMER and OBSERVATIONS unset. Never reuse an intake grant for dispatch. Enforce isolation at the identity provider as well as in Fabric1.
4. Run both dry builds. Use private bindings or an authorized internal route for dispatch. Start with one synthetic project and one slot. Leave automatic reads off until evidence, tenant isolation and the approval path have been checked with the real identities.

```sh
npx wrangler@4 deploy --dry-run -c workers/fleet/wrangler.intake.jsonc
npx wrangler@4 deploy --dry-run -c workers/fleet/wrangler.dispatch.jsonc
```

## Supply an independent request

For a project and a mounted task, write a single UTF-8 JSON object of up to 4,096 bytes at `projects/<project>/<task>.json`. Use the exact task ID including any namespace. Keep it stable through retries. The first slot in the press example accepts a request like this.

```json
{
  "format": "fabric1.request.v1",
  "project": "prj_00000000000000000000000000000000",
  "task": "turn_1",
  "turn": 1,
  "at": 0,
  "unit": "s",
  "source": "together"
}
```

The slot clock and stream ID must match the assigned packet. The worker does not list the bucket, follow a URL or process project text. It returns the current ticket, the lane for that stream and an evidence ID prefixed with `r2.` containing the object version. Preserve the original contents independently if retention requires replay. An overwritten R2 object may no longer be recoverable by version. A missing, malformed, stale or mismatched record produces a failed attempt. Stage requests before dispatch and handle failures before the retry allowance is exhausted.

## Recheck a decision

The dispatcher orders the allowed responses by remaining order count, highest first, then lower lane number. To reproduce a reference, encode the following array using JSON.stringify with no spaces, then take the lowercase SHA-256 hex digest of its UTF-8 bytes. Prefix with `retain.`.

```js
["fabric1.retain.v1", ticket, prefix, choices, lane]
```

Use the exact project, task and attempt joined with periods for ticket. Prefix is the observed string before this turn. Choices is the ordered array of permitted [lane, kept] pairs shown in the project ledger. Lane is the selected integer. See [the shared computation](../../src/domain/cloud/turn-decision.ts). The reference is reproducible by anyone with the inputs. It is not a signature. Match project events to the authenticated worker and independently check evidence.

## Stop and recover

Each request performs at most the configured wave. A replayed claim returns duplicate without performing work. Retry an ambiguous report only with its original payload and key. A failed or expired lease may already count toward the project budget and duty restrictions. Disable dispatch and revoke the grants before rollback. Check running projects for pending review and open leases. A person can pause or cancel a project. Only an independent human can approve the transcript. Worker receipts report zero model cost. Account for storage, compute, network and human review separately.
