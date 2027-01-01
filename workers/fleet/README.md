# Fabric1 edge worker

One deployment represents one workspace and one role. The operator chooses a role, a trusted MCP endpoint, one credential source and one read-only performer. A claim cannot choose an endpoint, tools, model or budget. The catch-all public preview has no secrets, no trigger and no access to workspaces.

For [turn projects](turns.md), run a dedicated intake worker with the authorized request bucket and a separate deterministic dispatcher. Both use the turn filter on the queue and the lease. A person checks the transcript.

## Try it locally

From the repository root run `npx wrangler@4 dev --local --config workers/fleet/wrangler.jsonc`. Visit `/health` for liveness and `/v1/example` for a synthetic release review. It compares three settings on the same 48 generated cases. The times and charges are estimates from the Fabric1 scheduler. The endpoint has no query parameters. Neither public route uses a model or database.

Run `npx vitest run tests/unit/fleet-worker.test.ts tests/unit/cloud-mcp.test.ts`. Set `ADMETOS_PLATFORM_DIR` to a local Admetos `platform` directory for the signed gateway test. The suite substitutes a controlled performer and test identities. To validate the edge bundle run `npx wrangler@4 deploy --dry-run --config workers/fleet/wrangler.jsonc`.

## Provision an operator-owned instance

1. Use a dedicated private service or Access-protected route. Give the deployment a distinct name per role and tenant. Turn off `workers_dev` in that configuration when using a private route. Keep `preview_urls` off. Install only reviewed code in the same account as the bindings.
2. Set `FLEET_ROLE` to the exact role in the reviewed plans. Set `FABRIC_MCP_URL` to `https://admetos.si/mcp/<organization>`, `https://mcp.admetos.org/<organization>` or the trusted Fabric1 installation's HTTPS `/api/mcp` endpoint. No URL arguments. Managed calls use `admetos_call` and the registered `pipes_` prefix. The direct endpoint requests the worker profile.
3. Prefer a private `CREDENTIALS` service binding. Its `POST /token` response must supply a short-lived `access_token` for that organization and endpoint. The service must authenticate its binding and issue for a stable worker identity. Alternatively set a dedicated `FABRIC_WORKER_TOKEN` secret. The direct token needs workspace grants `runs:read`, `runs:write` and, only to load named procedures, `systems:read`. Issue it under a dedicated least-privilege principal. Keep approval authority and private memory out of this identity. A profile reduces discovery size, while the server enforces permissions.
4. Create an independent high-entropy `DISPATCH_SECRET` of at least 32 printable characters for the HTTP dispatcher, using the secret store. Pass this value as an HTTP bearer. Leave it unset for a scheduler-only installation. Never reuse the grant or model credential. Never place credentials in `wrangler.jsonc`, URLs or log metadata.
5. Bind a private `PERFORMER` or explicitly configure the model option below. Review the destination and retention policy for all data. A worker sees the project input, its task, direct predecessor outputs allowed by the plan, and named procedures. Sensitive-text screening is a precaution. Supply only data cleared for that destination.
6. Give the provider its own hard spend limit. Configure Cloudflare rate limits and access controls on private routes. Test one synthetic project, check the task receipts, review the journal and delivery health, then authorize a rollout. Disable triggers and revoke the grant to stop consumption. Pause projects or use the workspace kill switch when work needs intervention.

## Feedback teams

Use distinct grants for an author and its reviewer. Queue discovery omits jobs reserved for another identity. A matching role can have several eligible jobs. The worker follows up to two additional pages when all slots are blocked and no sync is due. A lease remains the authority for each task. A long queue with one identity can still need a dedicated reviewer. See [feedback systems](../../docs/product/feedback.md).

The performer receives `task.feedback` only inside a review system. Each entry contains a round, limit, side and optional input IDs. Read the corresponding outputs in `task.inputs`. A review exit can also declare a field and type. Return JSON in the result string with that field path. Use integers for numbers. If the field is empty, return the entire value, plain text for strings. Malformed readings consume their reported charge and count as failed attempts. The worker discards extra feedback fields before handing the task to the performer. The platform cannot hide a threshold or answer key that an author includes in ordinary instructions or project inputs.

## Bounds and execution

The defaults are two parallel slots (maximum six), 12,288 input bytes (maximum 65,536), 512 output tokens (maximum 2,048) and 10,000 microdollars per task (maximum 1,000,000). Set `MAX_PARALLEL`, `MAX_INPUT_BYTES`, `MAX_OUTPUT_TOKENS` and `MAX_TASK_MICROS` explicitly for other ceilings. The task reservation can only lower the worker's spend limit. In-plan parallelism, workspace limits and deadline continue to apply. One US dollar equals one million microdollars.

- A private `PERFORMER` receives a JSON `POST /execute` with `task` and `procedures`. Honor the `Idempotency-Key` and `X-Cost-Limit-Micros` headers at the service. Return JSON with boolean `success`, a safe `result` string up to 2,048 characters and integer `costMicros`. Optional `usage` contains measured `inputTokens`, `outputTokens` and optional `cachedTokens` (included in input). Never perform external effects.
- To opt into OpenAI Responses instead, set the `OPENAI_API_KEY` secret, `OPENAI_MODEL`, `INPUT_MICROS_PER_MILLION` and `OUTPUT_MICROS_PER_MILLION`. Use ceiling rates in microdollars per million tokens that cover all applicable tiers. The worker estimates an upper bound using UTF-8 bytes plus message overhead, disables storage and tools, requests a structured result and computes the charge from returned usage at configured rates. Cached inputs use the full input rate. Reconcile with provider billing. Provider-side spend caps are essential if pricing, overhead or reporting changes.
- A wave leases for at most 180 seconds and reserves time to report. On an ambiguous provider response it reports failure with the capped charge. A lost acknowledgment triggers one retry of the identical receipt. A replayed claim never calls the provider. Check pending receipts against the journal before further action. Expiring a lost read charges its reservation before any allowed retry. Exactly-once provider execution cannot be guaranteed across different attempts.
- Only agent tasks with the read effect are eligible. Human decisions, child runs and external actions require their own authorized executors. Retries operate within the plan's attempt ceiling.

## Drive work

`GET /v1/queue` returns ready and overdue project IDs. `POST /v1/dispatch` accepts the following JSON with a real project ID, a stable wave key and an optional slot count.

```json
{"project":"prj_0123456789abcdef0123456789abcdef","key":"wave-42","count":2}
```

Reuse the same key only for delivery retries. Each claimed slot is deduplicated per project and worker identity. Idle slots do not hold leases. A new wave can pick up newly released successors. Send `"op":"sync"` for due projects. On HTTP 207 examine each slot. On backpressure respect `Retry-After`. Look up a pending result before trying again. Only status, usage and identifiers return to the dispatcher.

For autonomous reads, the deployment owner can set `ALLOW_AUTONOMOUS_READS=true` and configure a Cloudflare scheduled trigger. No trigger ships by default. One tick synchronizes up to two due projects, reads the queue and shares the slot limit across ready projects. It exits after one wave, even when tasks remain. Trigger frequency controls queue delay and request cost. Choose an interval compatible with the longest wave, provider quotas and budget. Scheduled logs contain counts only. The application journal and Admetos outbox hold durable evidence and omit task text from telemetry.

### Managed mandates

An operator may bind one existing Admetos mandate with `FABRIC_MANDATE_ID` or supply `mandate` alongside `access_token` in the private identity service response. If both are present they must match. Only the organization gateway accepts these IDs. The Worker puts the mandate on the outer `admetos_call` request, outside the task arguments. Admetos checks the actor, authority, interval and limits. A refusal stops the operation. An external task cannot configure the gateway, grant or mandate.

## Decisions

An assigned read-only task may carry `routes`, an array of two to eight approved labels. Return one exact label in `route` on success. The result still contains the supporting evidence. A service binding receives the labels under `task.routes`. For the Responses adapter the worker requests a strict enum with a nullable route for unsuccessful reports. Missing or invalid choices produce a failed receipt with the measured cost. Only the server unlocks dependents. A skipped task never goes to a worker.

See [routing and per-path evidence](../../docs/product/routing.md) for a complete example. If a deployment includes an earlier worker, update it before allowing routed plans into its queue.

With [route voting](../../docs/product/voting.md), return exactly one decision per lease. The service can acknowledge a successful call with `vote_recorded` while it awaits more samples. A `no_majority` receipt ends the project. Never submit extra samples on the same attempt or turn a split into an automatic retry. One task can reach attempt eight with five votes and three allowed retries. Keep an independent per-call ceiling.

## Dedicated observation fleet

Use the [private trial reader](../observations/README.md) and `wrangler.observer.jsonc` for measurement projects. This fleet opts in on both the indexed queue and the lease. It sends only trial conditions and an attempt ticket to the private service. Ordinary workers cannot claim these tasks by matching a role alone. An `outside` receipt records evidence that matches no model and ends the project. Investigate before launching a new project.
