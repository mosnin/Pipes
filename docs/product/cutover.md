# Admetos cutover

Use this procedure only with a verified installation and a change owner. Record both the prior workspace owner's approval and the destination organization owner's approval in a protected change ticket. Retain approvals, access review, backup evidence, build SHA and test outcomes there. Keep session cookies, secrets and customer data out of tickets, analytics and public examples.

## Check the server package

After `npm run build`, run `npm run -s check:package` in the same checkout. This reads the production server route manifests, counts shared files once and checks that every route using the skills catalog can load it. It also requires the client and guide in the agent kit route. Unrelated local files, missing manifests and missing dependencies fail the check. Compare the file counts after framework and layout changes. The byte count measures the union of traced dependencies and excludes the function entry points, platform overhead and transfer compression.

Keep the mock file store local. Its database is created at runtime and excluded from packaging. The deployment still needs the identity, data, event and recovery checks below. A clean package gives no evidence of those services.

## Check the installation

Use a trusted process with the intended server environment already loaded. Run `npm ci`, then choose the scope. These commands do not edit an installation.

| Command | Evidence |
| --- | --- |
| `npm run -s check:deployment -- --access` | Production origin, Admetos client, session, key separation, explicit provider mode and storage settings |
| `npm run -s check:deployment -- --organization --json` | Access plus gateway address, event configuration, revocation keys and scheduler. Optional features are listed separately. |
| `npm run -s check:deployment -- --public` | Three anonymous reads at the official domains. Compares Accounts discovery, public service indicators, callback and permission declarations, event contracts, objects, product identity and MCP definitions against the checked-out manifest. Import the JSON report into [Installation coverage](installation-coverage.md) to inspect dependencies. |

The command returns 0 for a match, 1 for missing or different evidence, and 2 for a usage error. It never displays an environment value or provider body. Prefix with `NODE_USE_ENV_PROXY=1` if the Node version and network require it. For a controlled deployment on another domain, use the local checks and verify that domain's registration with its operator. The public mode always targets `fabric1.si` and `admetos.si`.

**Agent compatibility.** Compare the saved manifest and the actual authenticated discovery report separately in [Agent assignments](assignments.md). Verify each approved file with its own identity before starting work. A public contract cannot verify a token. The agent kit ships the definitions for its own release.

**Signal dispatch.** Deploy the app and Convex lease guard together. Validate against the [Worker runbook](../../workers/signals/README.md) before enabling either role. A matching public manifest alone cannot establish support for the nested pass guard. Check preflight with the intended account and a controlled two-round project. Keep the instrument reader private. Confirm disable, duplicate, partial and recovery behavior before production use.

**Document recovery.** In [Document recovery](storage-recovery.md), compare read and write timeouts on the responding server. Look up the outcome of any uncertain write before replaying an action.

**Release review.** A verified operator on the explicit allowlist can open `/admin/release` in the intended workspace. The review separately reads the workspace's organization mapping, the publisher configuration in Convex and the local subscriptions for this organization. Each subscribed type must have a unique record for the current webhook endpoint with a readable sealed secret. An incomplete result can mean a stale endpoint, duplicate, key change or registration failure. Investigate delivery and remote subscription status before any repair. Keep the previous key available during a planned migration. Export checks saves only status codes, counts and the check time.

These signals do not establish delivery, ownership of an external service, entitlement to a plan, recoverability or worker health. Keep the target commit and separate evidence from a canary workspace with the report. Verify that both removed and active members get the expected result after a switch.

## Before enabling audit signatures

Keep a separate installation key for [signed activity](audit.md). Pin its public fingerprint in a separately controlled record, export a known grant decision and verify the file from an independent machine. Retain the result, request ID and key history. Key presence in the operator review proves configuration only. Repeat the test after each rotation.

## Before accepting sign-ins

1. Inventory current users, plans, workspace IDs, worker grants, OAuth clients, service connections, triggers and in-flight work. Review who will gain access under the destination organization. Export a restorable backup and verify restore in an isolated environment. Drain or pause the old workers, invitations, account writes and timers. Review connections and secrets before importing into a different trust boundary.
2. Provision [Accounts, Convex and event delivery](../admetos.md) for this installation. Configure the same canonical issuer on both the Next.js server and Convex. Use `PIPES_CONVEX_SERVER_KEY` for a dedicated server key. Set production mocks off. Require a trusted origin, HTTPS and the registered `pipes` audience. Keep the original Better Auth secret in its server-side store only if confirming still-active legacy sessions. Never enable password sign-in as fallback.
3. Run `npx convex codegen` and the checks below using the selected project. Deploy compatible tables and functions before sending traffic. On the target run `npx convex run --prod admetos:indexIdentities '{}'` with an operator identity. Repeat while `more` is true. This touches up to 200 legacy users per call. A first sign-in refuses a partial match set above the bounded compatibility window. Returning subject lookups use the existing identity index.
4. For a store with pre-index cloud projects run `npx convex run --prod documents:reindexWork '{}'`. While `after` is non-null pass the prior result's `after` string in the next JSON argument. Each call visits at most eight projects and rebuilds read-only eligibility from pinned task types, readiness and remaining budget. The active index continues to update atomically on writes. Re-running is safe.
5. Complete the [monthly usage migration](usage.md#deploying-the-read-model) before fleet traffic. Deploy the compatible provider before the app, then run `npx convex run --prod documents:reindexUsage '{}'` until `more` is false. Compare two workspaces and test contention for the last monthly start.
6. Verify the event bus, end-session, webhook keys, subscriptions, plan state, worker limits, published workflow pins and a canary tenant before admitting customers. Require the actual provider and workload checks in addition to simulations.

## Account linking

Existing subject bindings continue unchanged. A currently signed-in, email-verified user can explicitly connect through the link screen. This links the identity only. A session missing the prior account's required MFA cannot be used. A workspace with existing records must be planned separately **before** the first sign-in of its owner or first creation of the target organization mirror.

## Reviewed workspace move

An operator with Convex deployment access can pre-stage one existing workspace into an unused organization. These are internal functions without public HTTP or MCP routes. Before staging, independently verify the old account owner and Admetos subject, including out-of-band recovery evidence if the original session expired. The change record must include the designated owner, the exact source workspace ID and target organization ID, and authorization to make existing records available to that organization. Inspect the membership mapping. Do not derive organization or subject IDs from a user-supplied email, slug or URL.

- Call `transfer:preview` with `workspaceId`, `ownerId`, `issuer`, `subject` and `orgId`. Check the plan, the workflow count (capped at 100) and that the target has no existing mirror. Already-bound identities, an ended organization or a second source owner are rejected.
- Call `transfer:stage` with those five fields plus a non-sensitive ticket `reference` and the exact string `<workspaceId>=><orgId>` in `confirm`. Retain the returned ID and expiry. The reservation lasts one hour. No data has moved. To abort before application call `transfer:cancel` with the returned `id`. Expired reservations never admit a transfer.
- During the reservation the designated owner signs in through Accounts. The issuer, subject, verified unique email, owner role, membership version, organization and prior ownership must still match. In one transaction Fabric1 binds the organization to the original workspace, keeps IDs and plan state, revokes workspace agent tokens, closes pending invitations, invalidates fresh old OAuth codes, records the decision and starts the new session. A failure inside the transaction rolls back the writes. Existing memberships do not grant access to another organization through Accounts. Check the resulting roster against the approved directory before reopening traffic.
- With a different owner and workspace, confirm isolation using synthetic entries. Check the old workflow and project URLs, current plan, human decisions, access revocation, events and a known read-only task. Issue fresh role-scoped worker grants. Enable schedules deliberately after reconciliation.

An applied move cannot be canceled. For recovery, fence traffic and workers, preserve the journal, reconcile external effects and restore from the verified backup in isolation. Reissue credentials and use a new reviewed cutover. Never restore revoked bearer credentials to service. A large workspace that exceeds a Convex transaction's write budget needs grants and invitations drained in controlled pages before cutover. Already-populated mirrors require a separate data reconciliation. The tool deliberately refuses to merge them.

## Check an optional Neo4j projection

The [dependency trace](work-trace.md) uses the caller's recent authorized work graph. The optional Aura index accelerates neighbor lookup for the exact current projection. The workspace remains authoritative. The server intersects any returned neighbors with the authorized links. Each projection is capped at 1,000 records and 3,000 links.

Use an isolated Aura database and a dedicated, least-privilege principal restricted to that database. Supply `NEO4J_URI`, `NEO4J_DATABASE`, `NEO4J_USERNAME` and `NEO4J_PASSWORD` from the operator's secret store to a trusted server process. Use the Aura hostname with the `neo4j+s://` or `https://` scheme and no port or path. Run `node scripts/check-graph.mjs --rollback` from the source checkout with dependencies installed. It opens an explicit transaction and performs **temporary writes** with two synthetic workspaces and a fresh, disposable key. It never loads workspace records or uses a production graph key. The check exercises the application's projection and lookup adapters, including overlapping IDs, stale writes, changed scope and replacement. It requests rollback and independently reads the two synthetic namespaces for leftovers. See [Neo4j Query API transaction handling](https://neo4j.com/docs/query-api/current/transactions/).

Require a successful exit and a `fabric1.graph-check.v1` record with `ok:true`, `rollback:"acknowledged"` and `absence:"confirmed"`. On timeout, missing cluster affinity, rollback failure or an inconclusive read, keep the projection disabled, review transaction state with the database operator and confirm cleanup. Never commit a test transaction to troubleshoot. This check does not enable synchronization or establish a production security review.

For connected operation, provision an independent high-entropy `FABRIC_GRAPH_KEY` of at least 32 characters on the server. Protect the graph and backups as sensitive metadata. The provider stores scoped identifiers, kinds, reference types, timing and topology. Keep grant revocation, workspace deletion and key rotation in the retention plan. Rotate temporary access before cutover. After a key change, retire prior projections under the previous key and repopulate from authorized records. Never give database credentials or graph keys to agents or the browser.

## Evidence

Run `npx vitest run tests/unit/admetos-transfer.test.ts tests/unit/admetos.test.ts tests/unit/cloud-convex.test.ts tests/unit/cloud-mcp.test.ts`. Provide `ADMETOS_PLATFORM_DIR` for the sibling gateway fixture. With `ADMETOS_ACCOUNTS_DIR` pointing at the sibling Accounts app, run `npx vitest run tests/unit/connected-accounts.test.ts` after building its SDK. It registers the current manifest, grants an installation, registers the subscriptions twice, checks coverage and delivers a synthetic key-retirement event twice using the Events queue handler. It also exercises organization selection, the work graph, withdrawal and back-channel logout. This fixture uses local storage by default. `FABRIC1_LOAD=local` selects a disposable Convex process at `http://127.0.0.1:3210` with the matching server key. These tests use controlled identities. They do not attest to a production issuer, customer transfer, compliance audit or signed release.

## Trigger ownership and recovery

New schedules, inbound keys and outbound endpoints carry the editor's workspace membership and organization. A loop timer carries the administrator's membership. A scheduled or webhook run checks the grant again when it records the start. The configuration revision must still match. Removing and re-inviting a person creates a different membership. A revoked sponsor, ended organization or changed organization blocks dispatch. Manual runs still check the current operator's own permissions.

For legacy workflow triggers with no recorded sponsor, the live workspace owner must be present. Older loop timers require the active version's recorded administrator. Before transferring an organization, disable all old triggers and have a person in the receiving workspace review each destination and explicitly re-enable the approved set. Rotate inbound keys and save outbound configurations again. New outbound signing secrets use the same authenticated encryption and production key policy as connections. An existing plaintext legacy value is migrated on the next trigger configuration write. Rotate it during cutover. Never put signing keys in the webhook URL.

A paused trigger does not backfill work from the pause. The scheduler coalesces missed minutes and advances the workflow schedule cursor only after successful start. A lost response reuses the due time as its key. Review outstanding starts before restoring cron, especially if manual runs have covered the outage. Reauthorize a blocked loop in its version panel. Check the configured timezone and schedule before turning it back on.
