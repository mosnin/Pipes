# Sign in with Admetos

Production Fabric1 uses Admetos Accounts through OpenID Connect. The registered app and MCP namespace remain `pipes`. Use a dedicated confidential web client with the callback `https://fabric1.si/api/auth/admetos/callback`. Register logout and event destinations for that installation.

## Deployment settings

| Variable | Where | Notes |
|---|---|---|
| `ADMETOS_ISSUER` | Next.js | Must equal the issuer in the discovery document. |
| `ADMETOS_CLIENT_ID` | Next.js | The confidential web client registered for app id `pipes`. |
| `ADMETOS_CLIENT_SECRET` | Next.js | |
| `ADMETOS_SESSION_SECRET` | Next.js | 32+ random characters. Seals the session and sign-in cookies. |
| `ADMETOS_EVENTS_URL` | Next.js | Optional. The event bus; with the three above, Pipes publishes the events below. |
| `ADMETOS_WEBHOOK_SECRET_KEY` | Next.js | Optional. 32 bytes, base64. With the bus settings, Pipes consumes Accounts member events (see Leaving an org); it seals the subscription signing secrets at rest. |
| `PIPES_CONVEX_SERVER_KEY` | Next.js **and** Convex | Use a dedicated secret of at least 32 random characters for the application data functions. The legacy aliases are documented below. |

Production requires a durable Convex store, `PIPES_USE_MOCKS=false`, the exact HTTPS `NEXT_PUBLIC_APP_URL` and the complete client and session configuration. Set `ADMETOS_ISSUER` in Convex too for the operator-assisted transfer. The current hosted issuer is `https://admetos.si`. The organization gateway defaults to `https://admetos.si/mcp/<slug>` and supports an explicit `ADMETOS_MCP_BASE_URL`.

In production or with any client variable set, missing configuration fails closed. `/login` forwards to Accounts, with separate confirmation for linking. Mock or password login is available only for local development without Admetos. Agent credentials are governed separately.

## Flow

`src/lib/admetos/`: `oidc.ts` (discovery, PKCE, token checks), `flow.ts`
(start, callback, back-channel logout), `core.ts` (linking, org, sessions; pure,
shared with Convex), `store.ts` (mock database or Convex), `cookies.ts`.

- Authorization code + PKCE S256 + `state` + `nonce`, `resource=urn:admetos:app:pipes`
  on the authorize and token requests. Scopes `openid profile email org:read`.
- Keys come from the discovery document's `jwks_uri`; the document must name the
  configured issuer. ES256 only. The cached key set is never older than two
  minutes (jose's default is ten), and a kid it does not hold refetches it at
  once, at most every 30 seconds, so a key Accounts stops publishing stops
  verifying within two minutes (ADR 0028). `signing_key.retired` (below)
  refuses it at once.
- ID token: signature, `iss`, `aud`, `exp`, `iat`, `azp` (when present or with
  several audiences), `nonce`; an email is required.
- Access token: `typ: at+jwt`, audience `urn:admetos:app:pipes`, exactly one
  `org` object with role `owner`, `admin` or `member`, and the ID token's `sub`.
- The session is a server-side row (`admetos_sessions`); the cookie holds only
  its id, sealed with AES-256-GCM. Seven days.

## Accounts

Returning users resolve by issuer and subject. Email changes never redirect the binding. A unique match to a verified legacy email requires proof of both logins. The person starts a same-origin POST from the link screen. The server seals the active legacy session ID and principal into the temporary flow cookie. It checks that same unexpired session again after validating the Admetos response. The session must have a verified address and satisfy any enabled two-step policy.

The link ends prior Fabric1 Admetos sessions and revokes tokens the person created. Legacy cookies cannot authorize product requests. A different subject cannot claim a linked account. Unverified or non-unique addresses cannot link. A new identity uses `admetos|<sub>`. Connecting the account leaves any personal workspaces in place.

For owner recovery and moving an existing workspace into an organization, follow the [cutover runbook](product/cutover.md).

## Org

The `org` claim is mirrored as a Pipes workspace (`workspaces.admetosOrgId`).
Roles map `owner → Owner`, `admin → Admin`, `member → Editor` and are re-applied
on every sign-in. The session opens in that workspace.

## Back-channel logout

`POST /api/auth/admetos/backchannel-logout` with `logout_token`: `typ:
logout+jwt`, the back-channel `events` claim, no `nonce`, `iat` at most five
minutes old, `jti` not seen before (replays get 400). Ends the sessions with that
`sid`, or every session of `sub` when there is no `sid`.

## Manifest

`public/.well-known/admetos-app.json` (id `pipes`, host `https://fabric1.si`).
It names the callback, the back-channel logout URL, the scopes, the agent scopes,
the events below and the objects Pipes shares. The unit test validates it against
`AppManifest` from `@admetos/contracts` when that package is checked out beside
this repo (or `ADMETOS_CONTRACTS_DIR` points at it).

`mcp.url` is `/api/mcp`, and `mcp.tools` names every tool it serves with its
effect (Admetos ADR 0025): `read`, `write` (Pipes can change it back), or
`destructive` (`cancel_run`, `forget_memory`, `edit_workflow_graph`, which can
delete steps). The effect lives on each tool in
`src/lib/mcp/tools.ts`, which also meters every non-read tool as a write, and
`tests/unit/admetos-mcp-manifest.test.ts` holds the manifest equal to the
route's `tools/list`. The gateway treats a tool the manifest leaves out as
destructive and irreversible, so a new tool is declared in the same change. `/api/mcp`
is the one declared `mcp.url`; the older design endpoint was folded into it.

## Agent tokens

An agent Admetos Govern verified can call the protocol API and MCP with an
Admetos agent token (Admetos ADR 0011) instead of a Pipes `ptk_` token. Anything
shaped like a JWT goes to `src/lib/admetos/agent-token.ts`, which checks it
offline against the issuer's JWKS: ES256, `typ: at+jwt`, audience
`urn:admetos:app:pipes` alone, at most five minutes long, a `jti`, no `act` or
`sid`, an `agent` claim whose id is the subject (`agent:agt_...`), and one `org`
with the role `agent`.

- **Where it acts.** In the workspace that mirrors the token's org. An org no
  workspace mirrors is refused (403), and so is every token while Admetos is not
  configured (401). So is an org Pipes was removed from or that was deleted,
  and an agent Accounts revoked or Govern stopped there (403; see Leaving an
  org).
- **What it may do.** `context:read` grants the read capabilities (systems,
  schema, templates, versions, validation). `context:write` grants design, execution
  and shared memory capabilities. Private memory and connection secrets require an
  explicit, separately issued grant. Without `context:write` the agent
  is a Viewer.
- **Who it is.** It acts as the workspace owner, and only while that person is
  still an Owner member of the workspace (see Ownerless workspaces). Every
  change is recorded with the actor `admetos:<agent id>`, so the audit trail
  names the agent, not the owner.

Refusals are logged by reason code, never with the token.

## Objects

Every record Pipes shares is named `urn:admetos:pipes:<kind>:<id>`.

| Kind | Universal kind | Opens at |
|---|---|---|
| monitor | document | `/monitor?tab=service&window={id}` |
| blueprint | document | `/systems?version={id}` |
| project | run | `/projects/{id}` |
| benchmark | document | `/evaluations?benchmark={id}` |
| evaluation | run | `/evaluations?report={id}` |
| claim | claim | `/o/claim/{id}` |
| system | document | `/systems/{id}` |
| workflow | document | `/systems/{id}` (a workflow is its system as agents walk it) |
| run | run | `/runs/{id}` |
| approval_step | work | `/o/approval_step/{id}`, id `<runId>.<nodeId>`, opens the run |
| loop | document | `/loops/{id}` |
| loop_version | document | `/o/loop_version/{id}`, opens its loop |
| simulation | run | `/o/simulation/{id}`, id `<systemId>.rpl_<hash>`, opens the replay on the observed page |

`ADMETOS_OBJECTS` in `src/lib/admetos/events-contract.ts` is the one list; the
manifest test fails if the two disagree.

The page itself does not check access. Its data comes from `/api/systems/{id}`,
and every service that takes a system, node, pipe, version, run, session,
proposal or approval id checks that the object belongs to the caller's workspace
(`src/domain/services/object_access.ts`). An id from another workspace answers
"not found", exactly as a missing one does.

## Events

All published types have the prefix `com.admetos.pipes.`. Check
[`ADMETOS_PUBLISHES`](../src/lib/admetos/events-contract.ts) and the deployed manifest together.

| Event suffix | Record |
| --- | --- |
| `system.created`, `system.archived` | Workflow definition and state |
| `blueprint.published`, `blueprint.retired` | Reviewed system version |
| `project.changed`, `run.changed` | Task or run progress and measured capacity |
| `benchmark.registered`, `evaluation.recorded` | Case counts and spend limits, or a simulation summary |
| `loop.created`, `loop.version_published`, `loop.activated` | Objective lifecycle |
| `claim.graded` | Human correction |
| `simulation.result` | Replay against recorded runs |
| `monitor.window_closed` | Opt-in aggregate service measurements |

[Service monitoring](product/monitoring.md) has its own consent switch and lifetime. Guarded dispatch requires additional consent to count checks and a separate switch to include stage totals in the event. Deploy the data service first. An older data service cannot enable the new counts.
A loop event's subject is the loop's URN. Its card carries the name and its
`about` link identifies the version. The objective, measures and triggers remain local. Loop events ride the documents commit that
changes the loop (`events` on `documents.commit`), so they are in the outbox
exactly when the change is.

- **When.** Only when `ADMETOS_EVENTS_URL` and the sign-in client are configured
  and the workspace mirrors an org. In provider mode these four variables
  (`ADMETOS_EVENTS_URL`, `ADMETOS_ISSUER`, `ADMETOS_CLIENT_ID`,
  `ADMETOS_CLIENT_SECRET`) must be set on the Convex deployment, because Convex
  publishes; without them nothing is recorded.
- **Outbox.** The event is written to an outbox in the same transaction as the
  change (`convex/admetosOutbox.ts` in Convex, the mock store otherwise; rules
  in `src/lib/admetos/outbox.ts`), so it is published if and only if the change
  commits, and a crash between the two loses nothing. The mutation schedules a
  drain at once; a Convex cron drains every minute as well, which is what picks
  up a row whose drain never ran or died mid-publish. In mock mode the request
  drains after its response. A drain claims due rows with a claim id and an
  11-minute lease, so two drains never send one row twice, and a drain whose
  lease lapsed cannot record an outcome over a newer claim.
- **The envelope** is CloudEvents with the Admetos extensions: `subject` is the
  system's URN, `data.object` its card (`{is: "document", title}`), plus
  `data.workspaceId`. The id is deterministic in the change, so a retry is the
  same event. The publisher is a machine token for the org (client credentials,
  `resource=urn:admetos:events`, `scope=events:publish`), cached until shortly
  before it expires.
- **Failures.** The bus's answer is read as the platform reads it
  (`publishVerdict`, Admetos ADR 0060). An outage, a 401, 408, 409, 425, a 429
  other than `unlinked_budget`, or any 5xx is retried with exponential backoff
  (30 seconds, doubling, at most an hour apart). After 8 attempts, or at once
  on a refusal (400, 403, 404, 422, a 429 `unlinked_budget`, or an
  installation refused at the token endpoint), the row is kept as a dead
  letter (`status: "dead"`, with `lastError` naming the status and the bus's
  error code, never a body, and `deadAt`) and a warning naming the event and
  its trace is logged. A token refusal is remembered for five minutes. Sent
  rows are pruned after seven days by a daily cron; dead letters are kept.
- **Dead letters** are listed in the platform's `DeadLetter` shape and put
  back, same event id and trace, by an operator:
  `npx convex run admetosOutbox:deadLetters` and
  `npx convex run admetosOutbox:redrive '{"eventId":"<id>"}'` (the mock
  store's `deadLetters` and `redrive` run the same rules).
  `tests/unit/admetos-delivery.test.ts` runs the conformance kit's
  `checkDelivery` over the outbox.
- **Trace.** Every call to Admetos (token mint, publish, the subscriptions API)
  sends a W3C `traceparent` and logs one line,
  `[admetos] METHOD path trace=<id> -> status`. An event's traceparent is
  stored on its outbox row (derived from its envelope id), so every resend,
  across restarts, continues one trace; one `ensure` run is one
  trace. Inbound events and back-channel logouts log refusals with the trace id
  of the `traceparent` they arrived with.
- **Privacy.** The card is the system's name. Never its description, nodes,
  comments or anything an agent wrote into it.

**Corrections (Admetos ADR 0056).** A person marking a completed run wrong
(the run page, `POST /api/runs/<id>/mark-wrong`, `runs.operate`) rejects the
work of the Admetos agent that walked it: the last `admetos:agt_...` actor to
complete a step, else the one that started it. Pipes publishes
`com.admetos.pipes.claim.graded` with the verdict `refuted`
(`src/domain/runs/correction.ts`): claim id
`urn:admetos:pipes:claim:correction.reject.run.<runId>`, `about` the run, the
fixed statement "The agent's decision is kept", made when the run ended and
due 30 days later, graded by the person (ADR 0061): their Admetos subject when
their account is linked to Admetos (signed in with Admetos, or linked to an
existing account at their first Admetos sign-in), read from
`admetos_identities` for the configured issuer; otherwise
`urn:admetos:pipes:member:<userId>`, which only Pipes can resolve. A run is
marked once (`run.marked_wrong` in the journal); the event rides the same
commit as the mark, and is published only within 30 days of the run ending.
No output, note or input leaves. `/o/claim/<id>` opens the run.

## Workspace connections

Set `ADMETOS_CONNECTIONS_URL` on the app server to the trusted Connections origin. Use the product's existing Accounts client and register `connections:read`. The server requests a token for the current workspace organization and `urn:admetos:connections`. Each decision obtains a fresh token and checks `GET /v1/toolkits` again for all required slugs. A token issued before an uninstall is never reused for the next decision. Only a usable connected entry for the required slug qualifies. No connection is created or credential returned. Review [the deployment checks, reservation protocol and recovery rules](product/workspace-connections.md) before enabling teams.

## Reading the Graph

The observed map (docs/observed.md) reads the Admetos Graph around a
workflow's URN (`GET /v1/graph/neighbours`, ADR 0067) with a machine token for
the org scoped `events:read`, which is why the manifest asks for that scope.
It reads only when the bus settings above are set and the workspace mirrors an
org; a 401 evicts the cached token and retries once, and any other failure is
shown on the page as other apps not shown, never as an error.

## Leaving an org

Pipes consumes `com.admetos.accounts.member.removed`,
`.member.role_changed`, `.person.erased`, `.installation.removed`,
`.organization.deleted` and `.agent.revoked`, and Govern's
`com.admetos.govern.agent.status_changed` and `.agent.deleted`, so access
Admetos ends, ends here at once rather than when a session or a five-minute
agent token runs out.

It also consumes `com.admetos.accounts.signing_key.retired` (ADR 0028: an
operator retired a signing key that may be stolen). The payload is `{kid}`
alone, with no `data.org`, so the signature against the org's subscription is
what makes it trusted. The instance that receives it refuses that kid at once
for every Admetos token (`forgetSigningKey` in `oidc.ts`); the others stop
within two minutes, when their cached key set ages out.

- **Order.** Accounts stamps `membershipVersion` on `member.removed`,
  `member.role_changed` and `person.erased`, and on the `org` claim of a
  sign-in. Pipes keeps the newest version it applied per (org, person) in
  `admetos_membership_marks`, a row that outlives the membership and is never
  erased. A change applies only when it is not older than the mark
  (`membershipChangeApplies` in `src/lib/admetos/membership.ts`); an unstamped
  change is older once a mark exists, and an erasure applies whatever its
  version. So two role changes delivered out of order leave the newer, and a
  sign-in with a token issued before a removal is refused
  (`membership_stale`) rather than putting the membership back.

- **Subscriptions.** On only when the bus settings and
  `ADMETOS_WEBHOOK_SECRET_KEY` are set; otherwise
  `POST /api/auth/admetos/events` answers 404 and nothing subscribes. After a
  sign-in, when the org lacks a subscription per consumed type,
  `src/lib/admetos/subscriptions.ts` creates them (`POST /v1/subscriptions`,
  machine token with `events:subscribe`), seals each once-returned signing
  secret (AES-256-GCM, additional data `<org>/<subscription>`) and deletes
  subscriptions whose secret it no longer holds. The manifest declares the
  same types in `events.subscribes`. Pipes has no scheduler (no Convex crons,
  no Vercel cron), so there is no sweep: an org mirrored before a consumed
  type was added (as `person.erased` was) subscribes to it at its next
  Admetos sign-in. **Operator step** after a deploy that adds a consumed
  type: have someone in each mirrored org sign in once, or that org does not
  hear the new event until somebody does.
- **Delivery.** `src/lib/admetos/inbound.ts` checks `admetos-signature`
  (HMAC-SHA256 over `t.body`, a 5-minute window, constant time, against every
  secret held for the org); every refusal is 401. It requires `data.org` to
  equal the envelope org and the subject to be that person's URN; org and
  agent events from Accounts must come from `adm://accounts` and name the
  envelope org, Govern's from `adm://govern` (or `adm://govern/<instance>`),
  and an agent is named by its `agt_` id (a change named by DID is ignored).
  One Convex
  mutation records `(org, event id)` and applies the change in the same
  transaction, so a redelivery changes nothing.
- **Removed.** In the workspace mirroring the org only: the person's
  membership is removed, their sessions in that workspace are revoked, the
  agent tokens they created there are revoked, and a `member.removed` audit
  row is written by the system actor. Removing the owner leaves `ownerId` as a
  record of who made the workspace, but it grants nothing (below).
- **Role changed.** Sets the role of a membership Pipes already holds, mapped
  as signing in would. It never creates a membership. Audited as
  `member.role_changed`.
- **Erased.** The person deleted their Admetos account. The first such event,
  from any org, marks their Admetos identity erased and ends every Admetos
  session of theirs: from then on signing in is refused (`account_erased`)
  before anything is written, so no membership comes back and no session row
  holds their name or email again. Pipes then does the removal above
  (whichever of the two events arrives first), drops the email on their
  feedback in that workspace, cancels pending invites to their address there
  and deletes their presence on its systems, audited as `person.erased`. Once they hold no membership in an org's
  workspace or anyone else's, the account is named "Former member" with no
  email, every Admetos session ends and loses their name and email, and every
  agent token they created is revoked. Systems, comments and versions they
  authored keep their author id and show "Former member"; their own personal
  workspace stays.
- **Uninstalled.** `installation.removed` with `appId` `pipes` (another app's
  is ignored): every Admetos session opened in the workspace mirroring the org
  ends and the workspace is marked ended, so agent tokens for the org are
  refused. Members, their `ptk_` tokens (Pipes' own) and every record stay.
  The next sign-in through the org means Pipes is in use there again and lifts
  the mark. Audited as `installation.removed`.
- **Org deleted.** `organization.deleted` does the same, and also ends every
  membership of the workspace with the agent tokens its member made there, as
  member.removed does. The workspace's records stay. Audited as
  `organization.deleted`.
- **Agents.** `agent.revoked` and Govern's `agent.deleted` refuse that agent's
  tokens for the org for good (`admetos_agent_blocks`). Govern's
  `agent.status_changed` to anything but `active` refuses them until Govern
  says `active` again. Pipes never stops an agent for reasons of its own, so
  that `active` lifts only the refusal Govern's status put on, never a
  revocation or deletion; an older status never overrides a newer one, by the
  envelope `time`. Audited in the workspace as `agent.blocked` or
  `agent.unblocked`.
- **Erased, outside Pipes.** An account linked on first sign-in from an
  earlier Auth0 account keeps that Auth0 user id as its `externalId` (anything
  not starting `admetos|` or `mock|`), and the Auth0 user itself still
  exists: Pipes only ever used Auth0's sign-in flow and holds no Auth0
  Management API client to delete it with. Auth0 sign-in is refused while
  Admetos is on, so it cannot reach Pipes, but it is still a copy of the
  person. **Operator step:** for each `person.erased` audit row whose
  metadata says `"account":true`, look up the user its `targetId` names and,
  when its `externalId` is an Auth0 id, delete that user in the Auth0
  dashboard (User Management, Users).

## Ownerless workspaces

Authority that comes from owning a workspace is read from live memberships at
the moment it is used, never from `workspaces.ownerId` alone:

- An Admetos agent token acts as the recorded owner while they hold the Owner
  role in the workspace; otherwise as the first other member holding Owner.
  With no Owner member at all the workspace is ownerless and agent tokens for
  its org are refused with 403 (`actingOwner` in `src/lib/protocol/auth.ts`).
- A Pipes `ptk_` token acts as the person who created it and is refused (401)
  once they are no longer a member, whether or not the token was revoked.
- Signing in never puts someone back in a workspace they own but were removed
  from: they land in a workspace they are still a member of, or a new personal
  one.

An ownerless workspace stays fully usable by its remaining members at their own
roles. Owner-derived actions resume when somebody holds Owner again, which
Admetos decides: it sends `member.role_changed` naming a new owner, or the new
owner signs in with the `owner` org role. Pipes never promotes anyone on its
own, and its own member settings cannot grant Owner.

## Tests

`tests/unit/admetos.test.ts` (sign-in, sessions, logout, manifest) and
`tests/unit/admetos-events.test.ts` (agent tokens with each refusal, scopes to
capabilities, envelopes, publishing through a fake bus, and the copied shapes
pinned to the platform contract) and `tests/unit/admetos-members.test.ts`
(signed removal, replay, wrong signature, another org, role changes, a removed
owner's agent and protocol tokens refused while the workspace stays open to its
other members, erasure and the sign-in refusal after it, uninstall, org
deletion, agents revoked or stopped by Govern, and membership versions applied
newest first whatever order they arrive in) run
offline against a fake ES256 issuer.

## Convex is server-only

The Next.js server authenticates each caller. The Pipes application queries
and mutations in `convex/lib.ts` require a `serverKey` before a handler runs.
The wrapper checks that key and removes it from the arguments. The server
client in `src/lib/convex/httpClient.ts` supplies it. Neither side accepts a
missing key or a key shorter than 32 characters. Workspace authorization
and role checks remain necessary after this boundary.

Configure `PIPES_CONVEX_SERVER_KEY` in both environments. Legacy deployments
can still read `PIPES_CONVEX_SECRET` and then `ADMETOS_CONVEX_SECRET` in that
order of precedence. For a rename, put the existing value under the canonical
name on both sides before retiring the aliases. For a rotation coordinate the
two changes during a maintenance window. Calls fail while the keys differ.
Never expose the value through public environment variables or a browser client.

## Auth0 session cookie

With Admetos off, the Auth0 `pipes_session` cookie is sealed with AES-256-GCM
under `PIPES_SESSION_SECRET` (32+ characters), like the Admetos cookies. Older
unsigned cookies no longer open, so those users sign in again. Without the
secret, the Auth0 callback answers 503 and no session is read.
