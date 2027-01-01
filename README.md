# Fabric1 (Pipes)

[Public systems lab](https://docs.admetos.si/pipes/lab) · [User guides](https://docs.admetos.si/pipes) · [Product map](docs/product/README.md) · [Release checklist](docs/product/cutover.md)

[Choose what to measure](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=choice&panel=sensors) · [Operating policy guide](docs/product/operating-policy.md) · [Agent procedure](src/skills/choose-an-operating-policy/SKILL.md)

[Check between sensor readings](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=continuous&panel=alias) · [Time bounds, replay and MLflow evidence](docs/product/continuous-limits.md)

[Test delayed reports across two routing designs](https://docs.admetos.si/pipes/lab#/studio?example=bursts&view=schedules&panel=reports) · [Control, cost, Systems Pro and Lean 4](docs/product/reporting-delay.md)

[Meter workspace runs and agent calls](docs/product/usage.md) · [Run the million-receipt check](scripts/verify-usage.mjs)

[Check 184 missing reservations in the regional grid](https://docs.admetos.si/pipes/lab#/studio?example=region&view=capacity&panel=proof) · [Verify a minimum overrun with Lean](docs/product/capacity-proof.md)

[Check one replacement or all 32 processors](https://docs.admetos.si/pipes/lab#/studio?example=regions&view=capacity&panel=allowance) · [Shared limits and a Lean 4 proof](docs/product/replacement-limits.md)

[Detect a shared overload across 24 cooling yards](https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale&panel=diagnosis) · [Sensor limits, Lean proofs and MLflow evidence](docs/product/measurement-trace.md)

[Compare equipment and controls together](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=architecture) · [Motion replay, design interactions and independent solver checks](docs/product/joint-design.md)

[Trace the source of a delivery](https://docs.admetos.si/pipes/lab#/studio?example=water&view=origins) · [Bounds, routing assumptions and independent verification](docs/product/material-origins.md)

[Compare five storage designs](https://docs.admetos.si/pipes/lab#/studio?example=grid&view=sharing) · [Composing physical stocks](docs/product/shared-stocks.md)

[Reconcile two repair cells during an outage](https://docs.admetos.si/pipes/lab#/studio?example=motors&view=balance) · [Control volumes and accounting rules](docs/product/material-balance.md)

[Check study evidence offline or in MLflow](docs/product/studies/tracking.md) · [Numeric importer](connectors/mlflow/import_studies.py)

[Check a whole assembly and its parts](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10) · [Study batches, call budgets and confidence](docs/product/studies/batches.md)

[Run an agent study](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=agent) · [Checkpoint and resume a nested study](docs/product/studies/README.md)

[Stress test a nested service](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=stress) · [Operating range, replay and fresh confirmation](docs/product/operating-range.md)

[Plan agent permissions](https://docs.admetos.si/pipes/lab#/settings?view=access) · [Run an evaluation with two tools](docs/product/agent-permissions.md)

[Compare five nested designs](https://docs.admetos.si/pipes/lab#/studio?example=supply&view=resilience) · [Search, replay and Lean verification](docs/product/resilience.md)

[Coordinate two labs](https://docs.admetos.si/pipes/lab#/studio?example=fleet&view=states&panel=progress) · [Inspect the service model](docs/product/cycles.md)

The release branch adds reusable system versions, supervised projects, worker
leases, answer tests and observed outcomes to the existing workflow editor.
The lab uses in-tab simulations. A managed installation requires Admetos
Accounts, a provider deployment and separately authorized worker services.

Pipes is where teams design, store and version the workflows and loops their
agents follow, and where agents run them. A workflow is a graph of steps
(agent steps, tools, human approvals, loops, conditions and routers). An agent
connects over MCP, starts a run and walks it one step at a time; Pipes holds
the procedure and the state, the agent does the work.

Next.js 16 (App Router) with Convex for storage, plus a mock mode for local
work.

## Features

- [Operating limits](docs/product/operating-limits.md) check all declared stock boundaries of a continuous assembly and find the interval of settings shared by every component. [Open the cooling loop](https://docs.admetos.si/pipes/lab#/studio?example=thermal&view=invariance).
- [Workspace connections](docs/product/workspace-connections.md) trace tool dependencies through nested systems. Editors can check shared outages, test repairs and inspect the next guarded action. Try Release desk in the public lab.

- **Visual editor.** Step types include agent steps, tools, human approvals,
  loops with iteration limits, and conditions and routers. Each step carries
  instructions, a done-when line, skills and connections
  (`StepSpec` in `src/domain/runs/types.ts`).
- **Runs over MCP.** An MCP server at `/api/mcp` (Streamable HTTP, OAuth 2.1
  or API tokens) with `list_workflows`, `get_workflow`, `start_run`,
  `get_current_step`, `complete_step`, `get_run`, `list_runs`, `cancel_run`
  and a few template, export and comment tools (`src/lib/mcp/tools.ts`).
- **Human approvals.** An approval step pauses the run until a person
  approves, rejects or sends it back from the Approvals inbox.
- **Triggers.** An inbound webhook per workflow, cron schedules and signed
  outbound run events (`src/domain/triggers`).
- **Connections.** MCP servers, HTTP APIs and skills that steps use, with
  secrets encrypted at rest (`src/domain/connections`).
- **History.** Versions, run history per workflow and version, comments and
  an audit log.
- **Templates and portability.** Starter templates, and import and export as
  `pipes_schema_v1`.
- **Usage and plans.** Runs, steps and calls are metered against monthly
  allowances (`src/domain/usage/service.ts`). Plans live in
  `src/domain/templates/plans.ts`: API and MCP access start on Pro, AI
  drafting is on Builder. Free stops new runs once its monthly runs are used;
  paid plans keep running and bill overage.
- **Workspaces.** Members and roles, invites, and API tokens with scoped
  capabilities.

## Run it

### Mock mode

No external services. Data lives in a local file, `.pipes-db.json` by default (`PIPES_MOCK_DB_FILE` moves it).

```bash
cp .env.example .env.local   # PIPES_USE_MOCKS=true, NEXT_PUBLIC_PIPES_USE_MOCKS=true
npm install
npm run dev
```

### Local Convex development

With no Admetos variables, a development server can use local password
accounts. Set the private key through the Convex dashboard or a protected
environment. Apply the local deployment settings before using the editor.

```bash
cp .env.example .env.local
# PIPES_USE_MOCKS=false
# NEXT_PUBLIC_PIPES_USE_MOCKS=false
# BETTER_AUTH_SECRET=<32+ random characters>
# PIPES_CONVEX_SERVER_KEY=<32+ random characters>
npm install
npx convex dev   # keep this running and use a second shell for the app
# Configure PIPES_CONVEX_SERVER_KEY on the selected deployment
npm run dev
```

No Convex account? `CONVEX_AGENT_MODE=anonymous npx convex dev` runs a local
backend on http://127.0.0.1:3210. Set `CONVEX_URL` to the deployment URL.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PIPES_USE_MOCKS`, `NEXT_PUBLIC_PIPES_USE_MOCKS` | `true` for mock mode, `false` for real mode |
| `NEXT_PUBLIC_APP_URL` | Public URL of the app |
| `CONVEX_URL`, `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Convex deployment |
| `PIPES_CONVEX_SERVER_KEY` | Shared secret between the server and Convex (32+ characters); set it on both. `PIPES_CONVEX_SECRET` and `ADMETOS_CONVEX_SECRET` are read as aliases |
| `BETTER_AUTH_SECRET` | Local account and migration secret (32+ characters). Falls back to `PIPES_SESSION_SECRET` |
| `PIPES_SESSION_SECRET` | Older name for the sign-in secret; also seeds the connection-secret key |
| `PIPES_ENCRYPTION_KEY` | Encrypts connection secrets (falls back to a key derived from `PIPES_SESSION_SECRET`) |
| `CRON_SECRET` | Bearer secret for `GET /api/cron/schedules`; call it every minute or few |
| `PIPES_ADMIN_ALLOWLIST` | Emails allowed into the internal `/admin` pages |
| `AUTH0_*` | Legacy development sign-in settings |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Optional: AI drafting |
| `ADMETOS_CONNECTIONS_URL` | Admetos Connections HTTPS origin for tasks requiring a workspace toolkit. Add `connections:read` to the installed product. Missing configuration holds those tasks. |
| `ADMETOS_*` | Required for production Accounts. Configure events and membership deliveries separately |
| `CREEM_*` | Optional: billing (see below) |
| `RESEND_API_KEY` | Optional: email |

See `.env.example` for the full list.

### Sign in with Admetos

Production uses Admetos Accounts. Register the application and configure
`ADMETOS_ISSUER`, `ADMETOS_CLIENT_ID`, `ADMETOS_CLIENT_SECRET` and
`ADMETOS_SESSION_SECRET`. Missing values in managed mode block sign-in.
Disable mock storage and verify the active organization, registered HTTPS
callback, logout, and grant boundaries before admitting traffic. See
[Accounts](docs/admetos.md) and [migration](docs/product/cutover.md).

### Billing (Creem)

Checkout creates a Creem checkout for the plan's product (`CREEM_PRODUCT_PRO`,
`CREEM_PRODUCT_BUILDER`) with `metadata.workspaceId`. `CREEM_TEST_MODE=1` sends
Creem calls to Creem's test API; it must be unset in production, where the app
refuses to start with it set (Vercel previews may use it). Point the Creem
webhook at `/api/webhooks/creem` with `CREEM_WEBHOOK_SECRET` set. Each event is
applied once, in order, and events Pipes does not act on are acknowledged and
ignored. See `src/lib/billing/webhook.ts`.

### Schedules on Vercel

`vercel.json` registers a Vercel Cron job that calls `/api/cron/schedules`
every minute. Vercel sends `Authorization: Bearer $CRON_SECRET`, and the route
refuses any call without it, so set `CRON_SECRET` in the project's environment
variables. Every-minute crons need a Vercel Pro (or higher) plan; on Hobby,
change the schedule to one Hobby allows or call the route from another
scheduler.

## Testing

```bash
npm run lint
npm run typecheck
npm run test          # unit tests (vitest, tests/unit)
npm run test:e2e      # end-to-end tests (playwright, tests/e2e)
npm run mcp:check     # the MCP server check (MCPJam) on /api/mcp, also part of npm run test; set MCP_CHECK_UPDATE=1 to rewrite tests/mcp-surface/pipes.json
```

Smoke tests against a running server in real mode:

```bash
# two accounts walking the main user journeys over HTTP; the second line also exercises paid-plan paths
BASE_URL=http://localhost:3000 node scripts/smoke-provider.mjs
SMOKE_UPGRADE_WITH_CONVEX=1 BASE_URL=http://localhost:3000 node scripts/smoke-provider.mjs

# workflows end to end: step specs, runs over MCP, approvals, connections,
# webhooks, cron, OAuth and usage (start the server with CRON_SECRET set)
BASE_URL=http://localhost:3000 CRON_SECRET=... node scripts/smoke-workflow.mjs
```

## Docs

- `docs/mcp.md`: the MCP server, authentication and the run loop
- `docs/admetos.md`: Sign in with Admetos, agent tokens, events and the manifest
- `docs/protocol.md`: the REST API, tokens, idempotency and rate limits
- `docs/errors.md`: REST error codes
- `docs/openapi/protocol.json`: OpenAPI description of the REST routes
- `docs/product_overview.md`: what Pipes does today
- `docs/architecture.md`, `docs/domain_model.md`: how it is built
- `docs/local_development.md`: running locally
- `docs/DESIGN.md` (the Podium design system) and `anti-slop.md`: the design rules every UI change follows

## Deploying

The repo deploys to Vercel as a Next.js app (`vercel.json`). Build with
`npm run build`; run `npx convex deploy` for the Convex functions.
