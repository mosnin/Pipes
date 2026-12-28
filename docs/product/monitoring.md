# Service monitoring

Open **Monitoring → Service** or **Settings → Trust and retention → Open monitoring**. The connected workspace has separate views for executions, imported traces, service health and Admetos delivery. The public lab has no connected service traffic.

## Consent and retention

An Owner or Admin may enable measurement. The default is off. Alerts and transfers to Admetos have separate controls. Enabling export requires a linked organization and configured event bus. The installation must grant event publication. Save writes the policy, authorizing membership and audit entry together. A conflicting policy change returns 409. The alert channel uses each member's notification and sound settings.

A policy change starts a new reporting period, clears the local aggregate history and retires the previous grant. Removing or replacing the authorizing membership, losing its administrator role or changing the linked organization invalidates its grant. Reauthorize explicitly. The outbox checks the grant, organization and active period again when claiming a queued measurement. An already claimed or delivered transmission may have left the service. Changes to this policy leave ordinary product events, audit entries and independent downstream retention untouched.

[Rate evidence](repair-rates.md) uses a dedicated local history of component states. A sampled request span, an agent hold or a service error counter cannot identify the time in active repair. Use separate records of component transitions and unobserved intervals. A rate review sends no telemetry from the public lab.

## What counts

- One authenticated MCP tool invocation counts as one call. Discovery, pings, transport errors before tool dispatch, unrelated APIs and unauthenticated requests are outside this metric. Each accepted batch element is measured independently.
- One authenticated POST to `/api/cloud` counts as one workspace operation. Passive reads and subscription refreshes stay outside the denominator.
- Timing starts in the authenticated handler and ends with its result or classified error. It excludes transport, sign-in, the after-response flush, waiting on a worker and any later project stages. Use run traces to investigate the actual workflow. Valid W3C trace headers on the API response preserve the request trace ID. An outbox event uses its own stable trace for delivery retries.
- Service errors, denied requests, conflicts, limits and invalid calls are disjoint. Replayed results also increment a separate counter. P95 is a bucket upper bound. Durations saturate at two minutes. For example, a 260 ms sample contributes to the 500 ms bucket.
- The application batches up to 128 observations per workspace over 30 ms after the response. It limits pending workspaces to 256 per instance and caches inactive status for up to 15 seconds. Late arrivals, overload, interrupted instances, deployment errors and a recent opt-in can leave gaps. Use receipts and the audit log for reconciliation. This series is unsuitable for invoicing.

## Guarded dispatch

A service can handle a command correctly and still hold the work. Count guarded dispatch is a separate switch, off until an administrator enables it. The stop threshold compares the share of stopped commands at a single stage against the selected limit. The default when enabled is 10%.

| Stage | What happens | When stopped |
| --- | --- | --- |
| Claim | The dispatcher checks one or more ready tasks. | No eligible task advanced after a connection hold. No attempt starts. |
| Begin | A reserved external task checks access before its work packet. | No packet is released. Check the reservation and expiry. |
| Renew | A worker checks access for a lease extension. | The prior expiry remains. Do not assume an ongoing action stopped. |

A command contributes once to its stage. Replays and failed transactions contribute no new guard decision. Inspections and queue polls are outside this count. Checks count as passed, unavailable or unverified. A missing usable entry after a successful read is unavailable. Failed, stale and unconfigured checks are unverified. A claim that encounters a hold and finds another eligible task counts as rerouted. Task totals can exceed the command total. A successful check says nothing about later delivery.

Select a stage to see its checks. Select an earlier interval to inspect that period. Export counts saves the displayed numeric stages, interval, threshold and basis. The local export can include small groups and open intervals. Keep it in the workspace. Verify a project's current access separately in [Connections](workspace-connections.md). Agents can use [trace-a-project](../../src/skills/trace-a-project/SKILL.md) with a specific project. An interval cannot identify the cause for a particular user.

### Rehearse an incident

[Open the dispatch rehearsal](https://docs.admetos.si/pipes/lab#/monitor?tab=service). The project engine runs forty independent projects per interval, with a simulated review and an external task. The clock advances five minutes per batch. No provider executes and no telemetry is shared.

1. Compare the intact first interval with the second. All forty claims passed. Eight of forty starts were held. The 20% stop rate alerts even though service errors stayed at zero. Only 32 renewals were reachable.
2. Select Claim, Check failed and 24 of 40 projects. Offer an independent archive task and run the interval. Twenty-four claims find alternate work. None stop. Just 16 reach Begin, too few to clear the earlier alert.
3. Restore access. The next forty projects pass. Select Renew and 4 of 40 to try the inclusive 10% threshold. Select an earlier interval to inspect a prior decision. Reset example to start over.

## Closed intervals

Convex schedules a close when the first sample opens a five-minute UTC interval. The service keeps the current interval and up to 12 completed intervals. An idle cleanup job expires measurements after the hour of closed history. A development file store advances on the next sample or monitoring read. The UI shows an open interval immediately after refresh. A partial first interval and any group below 20 calls are ineligible for notifications and export. Empty periods have no data.

The error threshold is inclusive. A P95 alert fires above the selected limit. Service errors take precedence over latency, then dispatch holds. Each dispatch stage needs 20 fresh guarded commands in one complete window. A rate equal to the threshold triggers the alert. A different stage's traffic cannot establish recovery. The affected stage must have enough commands below threshold in a later complete interval. Only the last hour of closed history counts. Emit a notification on change and one on recovery. The absence of measurements does not imply recovery. An administrator can disable alerts independently of collection.

The only new measurement event is `com.admetos.pipes.monitor.window_closed`. Its envelope identifies the organization, workspace and an opaque period with the window start. Its fields are `start`, `windowMs`, `calls`, `mcp`, `errors`, `denied`, `invalid`, `limited`, `conflicts`, `replays`, `meanMs`, `peakMs` and `p95UpperMs`. Sharing dispatch counts requires its own opt-in alongside collection and general sharing. The optional `guardedDispatch` object contains only eligible claim, begin and renew groups with `commands`, `stopped`, `diverted`, `granted`, `missing` and `unverified` counts. A busy workspace cannot qualify a stage with fewer than 20 commands. There are no prompts, outputs, names, paths, tool arguments, toolkit slugs, credentials, user IDs or trace identifiers in the aggregate. Accepted envelopes have the [standard delivery retention](../admetos.md). Configure and audit any downstream subscribers separately.

## Rollout and verification

Deploy the data functions first and verify `guardSchema` is 1 on a signed-in metrics read. The app disables the control and rejects a new dispatch policy with HTTP 409 when the older store cannot count guard decisions. Check monitoring consent, member revocation and delivery before shifting traffic. The public sample exercises only the model.

Run the browser integration in a clean checkout with an existing release build, no environment files, a local Chromium executable, OpenSSL, a prepared sibling Accounts checkout and the disposable Convex setup below. Set `FABRIC1_LOAD=local`, `FABRIC1_BROWSER_CHECK=local`, `FABRIC1_CHROMIUM` and `ADMETOS_ACCOUNTS_DIR`. Run `npx vitest run tests/unit/connected-browser.test.ts`. The fixture signs in through the isolated Accounts application, exercises the production server with a temporary local TLS connection to Convex, checks workspace and MCP calls, ends the session and verifies that subsequent access returns 401. Use `FABRIC1_LEGACY_METRICS=1` only when rehearsing against the previous data service.

Run `npx vitest run tests/unit/monitoring.test.ts`. For the real local Convex case use the disposable server setup in [dispatch](dispatch.md) with `FABRIC1_LOAD=local`. The browser test requires an isolated local Builder workspace and `FABRIC1_DISPOSABLE=1`. It creates and revokes a local test token and resets the monitoring policy.

Set `ADMETOS_ACCOUNTS_DIR` to the sibling platform's `apps/accounts` directory after installing the locked Accounts and Events dependencies and building the contracts and SDK. Enable the native SQLite binding. Run `npx vitest run tests/unit/connected-accounts.test.ts`. Its fixture uses the sibling Accounts application, in-memory issuer and D1 test databases, fresh machine credentials, signed tokens and the actual Events Worker handler. It verifies a duplicate delivery, installation removal, an organization switch and signed back-channel logout. No production issuer, hosted D1 database or webhooks are used. The optional local Convex adapter requires the same disposable setup as the load test.
