# Test a system and its parts together

[Open the service desk example](https://docs.admetos.si/pipes/lab#/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10) · [Plan one study](README.md) · [Read a scheduling test](../operating-range.md)

A service desk prepares a repair and hands the brief to an engineer. Intake and resolution run inside the desk, which runs inside the recovery system. A component can meet its own deadline while the time left for the final handoff shrinks. Test the assembly as a first-class subject alongside its pinned definitions.

```mermaid
flowchart LR
  subgraph Recovery[Service recovery]
    subgraph Desk[Service desk]
      Intake --> Resolution
    end
    Resolution --> Handoff
  end
```

## Reproduce the example

1. In **Evaluations → Study batch**, open **Try service recovery**. The lab creates one saved report for the assembly and one for each original definition. Changes stay in the current tab.
2. Keep normal, slow and outage shares at 70, 20 and 10 percent, with a maximum shift of 10 percentage points. Set a limit of two calls and two concurrent studies. Select **Stop at reports**.
3. Run the batch. The first two reports finish, three stay pending and ten comparisons retain an allocation. Download the request, result and pending work. **Review pending work** loads only the last three assignments without submitting them.
4. To review all five results on one screen, edit the original assignment before starting or open the example again with its default limit of five. Each result uses a simultaneous lower bound. Re-reading an existing report reproduces its scenarios and provides no additional independent evidence.
5. Inspect the system row, then **Inspect source**. Path 2 is the limiting field-service route. The separate original versions all clear their own scheduling targets. Select the resolution row and **Inspect installation** to see the part within its parent.

| Definition | Installation in recovery | Worst proposed bound |
| --- | --- | ---: |
| Service recovery | Whole system | 88.9% |
| Service desk | desk | 97.1% |
| Intake | desk.intake | 97.5% |
| Resolution | desk.repair | 96.4% |
| Handoff | handoff | 97.5% |

These are synthetic scheduling estimates for this fixture, rounded for display. The assembly target is 90%. The component tests use their own targets, clocks and original settings. Their pass rates cannot be multiplied into an end-to-end guarantee. Local overrides participate in the assembly test only. A held result warrants an investigation of deadlines, queues and adaptations. It does not establish a cause.

## One manifest for a team

Choose **Assembly** to work from a particular version and its report. The inventory follows every pinned frame and groups occurrences by version ID. It retains paths for repeated and adapted occurrences. A source report may be older than the current review report. The root uses the report you opened. Each component uses the evidence associated with its release.

**Workspace** shows recent definitions. For these the review report takes precedence, then the latest listed simulation. An editor can generate new reports. A new simulation uses 256 trials, seed 73231 and a balanced objective unless the JSON specifies another choice. A saved report is a read. A goal or wired assembly creates a design even when the batch stops at reports.

**JSON** accepts 1–32 assignments up to 512 KiB. Use a unique letter-led ID up to 32 characters with letters, digits, underscores and dashes. Supply the same `source` and, when needed, `options` as in an [individual study](README.md). All items use the shared mix and shift. Endpoints, grants, call limits and permission to retest stay outside every file. Review goals, transfers and data sensitivity before importing.

Use [batch.json](batch.json) to plan two related maintenance studies offline. One assignment tests a repair review. The other checks whether a replacement technician can reach the site on time. Both create drafts if dispatched. From the extracted kit directory, run the following commands with the downloaded file.

```sh
node client.mjs batch-plan < batch.json
node client.mjs batch-plan draft < batch.json
```

The first plan permits up to four calls. The second anticipates up to eight with retests. The comparison count stays at four. These commands plan work only.

## Agent commands

The [kit](https://docs.admetos.si/pipes/fabric1-agent-kit.zip) requires Node 22 or newer. Use the intended organization, Admetos MCP endpoint and scoped credential. Keep credentials out of files and shell history. The public lab cannot issue production grants.

```sh
node client.mjs batch-from-report < selection.json > batch.json
node client.mjs batch-plan < batch.json
node client.mjs batch 5 2 < batch.json > result.json
```

Use a real report identifier in the selection file.

```json
{"report":"ev_00000000000000000000000000000000","mix":[70,20,10],"shift":10}
```

The first command requests `get_evaluation` with `stress.show` set to `batch`. This is one read before the budgeted invocation. It returns an assignment containing report and version IDs. The service reads each distinct component in the caller’s workspace with up to four concurrent reads. It refuses a missing release report and an assembly with more than 32 distinct versions. It never substitutes an evaluation write. The agent needs only `get_evaluation` with `systems:read` for a saved-report batch.

Inspect the plan before dispatch. For a new design grant only the methods the plan lists. The client checks the complete planned write route in advance. Each server call rechecks current authority. The interaction budget counts attempted study tool calls. It excludes tool discovery, setup, internal database reads, request bytes, simulation computation and operator time.

| Start for one item | Stop at reports | With one authorized retest |
| --- | ---: | ---: |
| Saved report | 1 | 3 |
| Saved version | 2 | 4 |
| Goal with independent checks | 2 | 4 |
| Pinned assembly | 3 | 5 |

Run `batch-plan draft` before an explicitly authorized `batch-draft`. The latter rechecks qualifying proposals on a fresh draft. The assembly and its original components are separate decisions. Retesting a component does not repin an assembly. Human release review remains separate. The kit cannot publish a version, start a project or perform an external action via these commands.

Use `--brief` only when a summary without resumable rows is sufficient. A full result contains per-item evidence, references and digests. Share only what is necessary. The smallest margin is the lowest proposed bound less its own target, taken on each latest returned assessment. If one or more studies stopped, pending and missing rows do not enter that comparison. Always report coverage.

## Pause and resume

Choose a budget of 1–160 calls and 1–4 concurrent studies. The scheduler reserves the full maximum for an item before its first call. It chooses the first waiting item that fits, so a smaller read can run before a larger write. Each completed item returns unused calls. A failed sent request stays charged. The scheduler never transfers unused statistical allowance. A client-side cap is local to that invocation. Split a fleet budget explicitly across workers, with no overlapping assignments. Do not treat separate clients as sharing a global quota.

A pause lets in-flight calls settle. A rate limit or failed request stops new admissions. Inspect ambiguous writes in the destination workspace. An item that already started cannot enter the automatically generated pending subset, even if a reply was lost. Preserve a reviewed single-study checkpoint for those cases.

```sh
jq -n --slurpfile q batch.json --slurpfile r result.json \
  '{request:$q[0],result:$r[0]}' | node client.mjs batch-pending > pending.json
```

The offline command checks the canonical request digest, row order, IDs and comparison count. It returns JSON `null` if no pending rows remain. The digest identifies the request. An untrusted result can lie about progress. Confirm the records before granting a new budget. A paused job authorizes no automatic retry.

## Review timing and case counts

[Download numeric evidence](tracking.md) for MLflow or independent recalculation. Keep the original family size, including pending assignments. Timing sums observed calls. The per-path numbers are simulated.

## Statistical contract

Declare N studies and two potential assessments per study, source and fresh retest. The family size F defaults to 2N. An explicit count must be between 2N and 64, so a partial continuation can retain the original size. A study with P paths, three service conditions and either one unchanged schedule or two distinct schedules has C = P × 3 × schedules cells. Each one-sided exact binomial lower bound uses a tail probability of 0.05 / (F × C). All cells are computed before choosing the adverse mix. The common region and every path use these same bounds. Rounding is conservative.

For the fixed planned assessments, the union bound gives an overall upper bound of 5% on at least one lower bound exceeding the true simulated pass probability. Dependence between cells is allowed. Within a cell the trials must be independent draws with the same probability under the specified simulator. Selecting a new policy from earlier evidence requires fresh trials with conditional validity. Treat replay, reuse of holdouts, adaptive changes to the plan and unmodeled dependence as limitations. The statistical statement applies to the fixed simulation family only. Real service levels require separately collected observations.

This finite equal allocation draws on Tian and Ramdas, [Online control of the familywise error rate](https://arxiv.org/abs/1910.04900), section 2. The implementation spends a fixed allowance. It makes no claim to implement an adaptive online procedure. A tighter result on a singleton does not replace a held batch result.

## Verification

From the repository root, use the commands below. The first three commands require the normal test dependencies. The proof checker uses Lean 4.37.1 and its standard library. The independent arithmetic check requires SciPy.

```sh
npx vitest run tests/unit/study-batch.test.ts tests/unit/study-session.test.ts
npx playwright test tests/e2e/study-batch.spec.ts
node scripts/verify-study-batches.mjs --ledger > ledger.txt
lean -DwarningAsError=true --run kernels/progress/Studies.lean < ledger.txt
python3 scripts/verify-operating-bounds.py
```

The scheduler exercise covers 2,752 synthetic runs, 50,376 started studies and 125,688 attempted tool calls, including 480 pauses and 480 injected rate limits. The Lean checker accepted 227,400 transitions from those runs. Each accepted step carries a proof of the corresponding model transition. The model bounds total attempts, remaining reservations and concurrency and prohibits sending after a stop. It does not prove the JavaScript implementation for every input or provide remote exactly-once semantics. The separate simulation checks exercise real nested schedules.
