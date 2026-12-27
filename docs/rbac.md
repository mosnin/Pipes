# Roles and permissions

Every workspace member holds one role. Roles are cumulative: each one holds
everything the role below it holds. One table in
`src/domain/permissions/index.ts` decides every check in Pipes, on every
surface (pages, REST, MCP, server actions). `tests/unit/rbac.test.ts` fails if
this page and that table disagree.

## Roles

| Role | Who it is for |
|---|---|
| Viewer | People who need to see workflows and runs, and nothing else. |
| Commenter | Reviewers who leave comments. |
| Editor | People who build workflows and run them. |
| Admin | People who run the workspace: members, tokens, rails, security. |
| Owner | One person per workspace, who also holds billing and can hand the workspace on. |

## Permissions

| Permission | Lowest role | What it allows |
|---|---|---|
| `workflows.view` | Viewer | See workflows, runs and their history |
| `comments.write` | Commenter | Comment on workflows |
| `workflows.edit` | Editor | Create, edit, version, archive and restore workflows, triggers and memory |
| `runs.operate` | Editor | Start runs, complete steps and cancel runs |
| `connections.manage` | Editor | Add and change connections (stored secrets are never shown) |
| `members.manage` | Admin | Invite people, change roles below Admin, and remove members |
| `tokens.manage` | Admin | Create and revoke API tokens |
| `audit.view` | Admin | Read the audit log and security activity |
| `rails.manage` | Admin | Stop runs with kill switches and set token limits |
| `loops.manage` | Admin | Activate, pause and archive loops (people only, never an agent) |
| `security.manage` | Admin | Set sign-in policies: two-step sign-in, session length, allowed email domains |
| `feedback.manage` | Admin | Triage feedback |
| `billing.manage` | Owner | Change the plan and billing details |
| `admins.manage` | Owner | Make, demote and remove Admins |
| `ownership.transfer` | Owner | Hand the workspace to another member |
| `workspace.deactivate` | Owner | Deactivate or reactivate the workspace |

Private memories are outside the table altogether: only the person who saved
one can read, find or forget it, whatever anyone's role, the Owner included
(see [memory.md](memory.md)).

Approval steps add their own rule: each step names the lowest role that may
decide it (Editor by default), and agents never decide approvals.

## Rules for changing roles

- Nobody changes their own role or removes themselves.
- Admins manage Editors, Commenters and Viewers. Only the Owner manages Admins.
- Nobody hands out a role above what they may assign: Admins assign up to
  Editor, the Owner up to Admin.
- There is always exactly one Owner. Ownership moves only by transfer: the new
  Owner takes over and the old Owner becomes an Admin, in one transaction.
- Removing a member takes effect on their next request. API tokens they
  created stop working at the same moment.
- Every change is written to the audit log with who, whom, and the roles
  before and after.

## Agents

An API or OAuth token acts with its creator's role, capped at Editor, and only
within the capabilities granted to the token (see [mcp.md](mcp.md)). A token
therefore never holds an Admin or Owner permission, and a token made by an
Admin who is later demoted to Viewer can only read.

## Refusals

A refused request gets HTTP 403 with `{ ok: false, error: "not_allowed",
permission, message }`. The message names the role needed, for example "You
need the Editor role or higher to start runs, complete steps and cancel runs."

## Adding a permission

1. Add a row to `PERMISSIONS` with its lowest role and a plain label.
2. Check it where the action happens with `assertCan(ctx, "...")` (domain) or
   `ensureCan(ctx, "...")` (route handlers).
3. Add the row to the table above. The test fails until you do.

## Local client access

The [agent permissions guide](product/agent-permissions.md) describes capability and named MCP grants. A workspace client with `systems:read` and `systems:design` may create drafts, evaluations, nested assemblies and experiments. It needs the present issuer's editor rights. Launch, publication, editing workflows and reading stored credentials require separate authority. An MCP tool restriction further narrows the grant. Issuing one disables REST for that token. Use a dedicated grant per identity.

An active Admin or Owner can use **Settings → API tokens** to pause or resume a client, record a review or revoke its grant. The action requires a person. A review records the decision time, reviewer and a date 7, 30 or 90 days ahead. It cannot extend an expiration or restore access. Grant changes and their audit records commit together. A second administrator must reopen a changed grant before deciding.

The form defaults to 30 days. The API accepts `expiresInDays` of 1, 7, 30, 90 or 365. Omitting it preserves the existing open-ended token behavior. Review existing tokens individually. The legacy `systems:write` capability includes other capabilities except private memory and connection secrets. Prefer smaller grants.

REST and MCP use a single indexed authorization against the local client grant, workspace and issuing membership. Repeated use in the same second updates the timestamp at most once. A re-invitation has a different membership ID. For clients predating membership binding, the creation time must fall within the current membership. Replace clients with missing or unverifiable dates. Project transactions also check access when the command reaches durable storage, including retries and replays.

Pausing blocks new requests. It cannot recall an external action already in progress. Review open leases and reconcile uncertain results before assigning work again. Manage centrally issued organization credentials in Admetos Accounts and Govern.
