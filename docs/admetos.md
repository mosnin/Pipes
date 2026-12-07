# Sign in with Admetos

Pipes can use Admetos, a standard OpenID Connect issuer, as its sign-in.

## Turning it on

Set all three, and Admetos is the **only** human sign-in:

| Variable | Where | Notes |
|---|---|---|
| `ADMETOS_ISSUER` | Next.js | Must equal the issuer in the discovery document. |
| `ADMETOS_CLIENT_ID` | Next.js | The confidential web client registered for app id `pipes`. |
| `ADMETOS_CLIENT_SECRET` | Next.js | |
| `ADMETOS_SESSION_SECRET` | Next.js | 32+ random characters. Seals the session and sign-in cookies. |
| `PIPES_CONVEX_SECRET` | Next.js **and** Convex | Provider mode only. 32+ random characters. Not Admetos-specific: every Convex function requires it (see below). `ADMETOS_CONVEX_SECRET` is still read as an alias. |

Leave any of the first three unset and nothing changes: Auth0 (or the mock
user in mock mode) works exactly as before.

When on:

- `/api/auth/login` forwards to `/api/auth/admetos/login`; `/api/auth/callback`
  (Auth0) answers 404; the old `pipes_session` cookie is never read; mock
  sign-in is off even with `PIPES_USE_MOCKS=true`.
- `/login` shows one button.
- If Admetos is configured but cannot work (no session secret, no `PIPES_CONVEX_SECRET`
  in provider mode, issuer unreachable), sign-in answers 503. It never falls
  back to Auth0 or the mock user.

No Pipes backend verifies Auth0 tokens: Auth0 was only used by the Next.js
callback, which is refused. Protocol (agent) tokens are Pipes' own and are
unaffected.

## Flow

`src/lib/admetos/`: `oidc.ts` (discovery, PKCE, token checks), `flow.ts`
(start, callback, back-channel logout), `core.ts` (linking, org, sessions; pure,
shared with Convex), `store.ts` (mock database or Convex), `cookies.ts`.

- Authorization code + PKCE S256 + `state` + `nonce`, `resource=urn:admetos:app:pipes`
  on the authorize and token requests. Scopes `openid profile email org:read`.
- Keys come from the discovery document's `jwks_uri`; the document must name the
  configured issuer. ES256 only.
- ID token: signature, `iss`, `aud`, `exp`, `iat`, `azp` (when present or with
  several audiences), `nonce`; an email is required.
- Access token: `typ: at+jwt`, audience `urn:admetos:app:pipes`, exactly one
  `org` object with role `owner`, `admin` or `member`, and the ID token's `sub`.
- The session is a server-side row (`admetos_sessions`); the cookie holds only
  its id, sealed with AES-256-GCM. Seven days.

## Accounts

- A subject's **first** sign-in links to an existing Pipes account whose email
  matches the verified email, and only when exactly one account matches. Linking
  ends that account's earlier Admetos sessions and revokes the agent tokens it
  created. An account already linked to another subject is refused.
- Otherwise a new account is created (`externalId` `admetos|<sub>`).
- Later sign-ins resolve by subject alone.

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

`public/.well-known/admetos-app.json` (id `pipes`). Its URLs use the placeholder
host `pipes.example.com` until Pipes has a production domain. The unit test
validates it against `AppManifest` from `@admetos/contracts` when that package
is checked out beside this repo (or `ADMETOS_CONTRACTS_DIR` points at it).

## Tests

`tests/unit/admetos.test.ts` runs offline against a fake ES256 issuer.

## Convex is server-only

None of the Convex functions takes a caller identity: the Next.js server
authenticates the person and then calls Convex. So every public function in
`convex/` is declared through `serverMutation` / `serverQuery`
(`convex/_server.ts`), which add a required `secret` argument, compare it in
constant time with `PIPES_CONVEX_SECRET` (alias `ADMETOS_CONVEX_SECRET`), and
strip it before the handler runs. An unset or short secret on Convex refuses
every call. The Next.js client (`src/lib/convex/httpClient.ts`) adds the
secret to every call and refuses to start without it.

The browser holds no Convex client; the editor reads through
`/api/systems/[systemId]`. A future live browser subscription would need real
user auth on Convex, not this secret.

Rotating: set the new value on Convex and Next.js together (calls fail between
the two). During a migration from `ADMETOS_CONVEX_SECRET`, set
`PIPES_CONVEX_SECRET` to the same value on both, then remove the old name.

## Auth0 session cookie

With Admetos off, the Auth0 `pipes_session` cookie is sealed with AES-256-GCM
under `PIPES_SESSION_SECRET` (32+ characters), like the Admetos cookies. Older
unsigned cookies no longer open, so those users sign in again. Without the
secret, the Auth0 callback answers 503 and no session is read.
