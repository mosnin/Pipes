# Loops

A loop is a standing objective, how its progress is measured, and the workflow
version that pursues it. Pipes stores loops and runs them; it does not grade
them yet.

## Shape

- **Head** (`Loop`, document kind `loop`): name, the workflow it runs, the
  objective, state (`draft`, `active`, `paused`, `archived`), the active and
  latest version. Written with compare and set on `rev`.
- **Version** (`LoopVersion`, kind `loop_version`): objective, 0 to 5
  measures, 1 to 10 triggers, autonomy, optional rails and skills, and the
  workflow version it pins. Written once and never again. Its id is `lv_` and
  the hash of the loop id and the canonical content, so the same content is
  the same version and publishing it twice changes nothing.
- **Workflow version** (kind `workflow_version`, id `<systemId>/<versionId>`):
  the frozen run snapshot a loop version pins. `versionId` is `wfv_` and the
  first 128 bits of the snapshot's sha256, the same id a run carries
  (docs/run_journal.md), and `contentHash` is the full hash. A run of the loop
  uses this snapshot, never the live design, and Pipes refuses to run one
  whose content no longer matches its hash.

A different objective is a different loop: publishing one is refused.

## What is accepted

`normalizeLoopVersion` (`src/domain/loops/normalize.ts`) refuses rather than
repairs, and names every problem. For now it takes `manual` and `schedule`
triggers only (event and condition triggers come with the bus consumer), and
autonomy `propose` or `act_with_approval` (`act` is not offered). Measures are
stored but not read yet.

## Who may do what

| Action | Who |
|---|---|
| Create a loop, publish a version | Editor or above, people and agents (`workflows.edit`). Both stay drafts. |
| Activate a version, pause, archive | A person with `loops.manage` (Admin). Never an agent, whatever its role: an Admetos agent token acts as the Owner, so the check is on the actor, not the role. |
| Start a loop run | Editor or above (`runs.operate`), only while the loop is active. |
| Read | Viewer or above. |

Every head change writes an audit row (`loop.created`, `loop.version_published`,
`loop.activated`, `loop.paused`, `loop.archived`).

## Surfaces

- MCP on `/api/mcp`: `list_loops`, `get_loop` (read), `create_loop`,
  `propose_loop_version`, `start_loop_run` (write). There is no MCP tool that
  activates.
- `GET /api/loops/{loopId}`, and `POST` with `action` `activate` (and an
  optional `versionId`), `pause` or `archive`. `activate` takes
  `requireReplay: true` to release only a version whose replay improved on the
  active one (docs/observed.md); without it nothing changes.
- The loop page, `/loops/{loopId}`: the objective, the state and every version,
  with Activate and Pause for people who may.
- Events through the Admetos outbox: `loop.created`, `loop.version_published`,
  `loop.activated` (docs/admetos.md).
