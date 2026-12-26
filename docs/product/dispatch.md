# Dispatch under load

## What the scheduler guarantees

One published project can contain 128 tasks. A task may depend on up to 32 others. A project can lease work to as many as 32 agents at once. These are enforced bounds per project. A workspace can have many independent projects. Provider limits, grants, workspace rails, approvals, available budget and deadlines can lower concurrency.

A claim reserves the full task cap. A receipt must name the original worker, task and attempt. Retries reuse the same command key. A lost read lease charges the cap before another attempt. An ambiguous external action stays on hold until a person reconciles it. No task type should treat a timed-out payment or message as permission to send a second one.

Convex is authoritative. Fabric1 collects a two-millisecond burst of up to eight commands for one project in one workspace per server instance. The mutation checks membership, active installation, grants, token revocation, agent stops and the dispatch switch independently. It replays an existing receipt or applies the next valid command to a private copy. Invalid commands contribute no changes. The final project and queue, every accepted revision, receipt, audit entry and configured Admetos outbox event commit together. Pausing or canceling bypasses the local queue. Waiting clients time out after 4.5 seconds. An unacknowledged request must be retried with the same key.

Projects containing pinned child workflows take the existing workflow path. This checks child execution rails and commits the run and parent revision together. A short local queue reduces contention. Cross-instance writers still use conditional writes and randomized retry delay. A separate audit index is best effort on this path. The revision and event journal remains transactional.

## Reproduction

The fixture in [cloud-load.test.ts](../../tests/unit/cloud-load.test.ts) uses 32 independent chains of four tasks, each with ten microdollars of capacity and a synthetic seven-microdollar receipt. The workers start a claim wave, then a report wave. Assertions check distinct claims, available budget, final state, revision 256, 256 receipts, 257 journal entries and 896 microdollars charged. Usage counts belong to test fixtures.

- Run `npx vitest run tests/unit/cloud-load.test.ts` for a delayed in-memory store.
- Set `FABRIC1_LOAD=1` for the Convex emulator as well.
- For a local server use an empty, disposable checkout, a local Convex instance and a fresh, matching test-only `PIPES_CONVEX_SERVER_KEY` in both processes. Run `CONVEX_URL=http://127.0.0.1:3210 FABRIC1_LOAD=local npx vitest run tests/unit/cloud-load.test.ts -t 'on local'`. This creates a synthetic workspace, users, tokens, task records and audit rows. Destroy the disposable instance after testing. The test rejects remote URLs.
- Exercise contention, cancellation, closed grants, replay, trial isolation and tenant boundaries with `npx vitest run tests/unit/{cloud-dispatch,cloud-convex,cloud-projects,answer-benchmark}.test.ts`.

## Development measurements

On 26 December 2026, delaying the in-memory write by a single event loop turn caused 3,754 failed revision comparisons and 351 busy responses with the initial optimistic retry loop. Serializing competing local writes reduced that to zero and finished in four rounds instead of fifteen. This model tests contention, not network speed.

Measurements below use the installed Convex 1.52.0 CLI and a disposable **local HTTP backend**, with 32 separately issued test tokens. Timings start after workspace and token provisioning and include the four intermediate reads. Batch counts refer to the command mutations alone.

| Run | Command mutations | Elapsed | Command p95 | Tasks done | Busy responses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single-command baseline | 256 | 21.381 s | 2.541 s | 128 | 0 |
| Bounded batches, first | 32 | 5.364 s | 0.840 s | 128 | 0 |
| Second | 32 | 4.457 s | 0.595 s | 128 | 0 |
| Third | 32 | 5.631 s | 1.189 s | 128 | 0 |

Median elapsed time in these three runs was 5.364 seconds. Command mutation count fell 87.5% under this synchronized arrival pattern. Sparse work can still require a full mutation per command. This measures scheduler and HTTP persistence only. It excludes MCP transport, issuer verification, network distance, model inference, third-party APIs, external monitoring delivery and production contention. Do not use these values as a customer SLA or a cloud cost quote.

One later setup run exceeded the local backend's one-second function limit while creating 32 tokens concurrently, before any task was dispatched. The fixture now provisions those tokens sequentially and still runs the task waves at full width. A verification run completed in 5.270 seconds with 0.798 seconds p95 and 32 mutations. The test does not establish a token-issuance throughput limit.
