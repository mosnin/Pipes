# Handoff observers

A private observer takes one retained record into one seat in a [handoff project](handoff-projects.md). The project can retain a discrepancy, stop a change and return findings to the parent system. The Worker cannot move the equipment, approve the round, query the project list or choose another job.

[Try the two-shift model](https://docs.admetos.si/pipes/lab#/studio?example=transfer&view=transition&panel=handoff) · [Try the parallel campus](https://docs.admetos.si/pipes/lab#/studio?example=changeover&view=transition&panel=handoff) · [Agent skill](../../src/skills/run-handoff-observer/SKILL.md) · [Deployment procedure](../../workers/handoff/README.md)

## Rehearse a lost report

1. Save the source, choose **Draft handoff system**, run its evaluation, publish the version and confirm. Enter a sample project input and start a project.
2. Choose **Observers** in the project and select the East job. Each installed copy has its own seat list. Select three minutes and **Prepare order**. The project remains unchanged. The six rehearsals each start with a separate copy of that project.
3. Select **Unknown receipt**. Save the sample order, receipt and record. Select **Check files** and select all three files together. This checks the order, receipt and record locally. At this point the project has no matching record.
4. To reproduce a reconciliation in the sample, return to **Handoff**, select **Observe east.moved** and **Claim task**. Choose **Fill example**. Use the sample record’s launch, arrival, observed value and evidence reference. Set actual cost to 0.001 USD. Record the observation.
5. Select East again. Under **Observers** check the same order and receipt. The project now holds the matching evidence. The lost acknowledgement still requires a journal check before releasing a reserve. Go to the first review. A separate person decides whether to proceed.

The sample uses synthetic records. Do not use an expected setting, simulated reading or this exercise to create production evidence. The service rejects sample files on the private path.

## Understand the six cases

For the two-shift sample the attempt cap is 5,000 microdollars and the test charge is 1,000. One dollar equals one million microdollars. The project column shows the simulated task charge at the end of the selected exercise. The Worker knows less than the project after a lost reply.

| Case | Work calls | Receipt | Confirmed | Unresolved | Project |
| --- | ---: | --- | ---: | ---: | ---: |
| Valid record | 2 | Recorded | 1,000 | 0 | 1,000 |
| Different setting | 2 | Stopped | 1,000 | 0 | 1,000 |
| Late completion | 2 | Stopped | 1,000 | 0 | 1,000 |
| Lost reply | 3 | Recorded | 1,000 | 0 | 1,000 |
| Unknown receipt | 3 | Check | 0 | 5,000 | 1,000 |
| Stale lease | 1 | Check | 0 | 5,000 | 0 before expiry processing |

Discovery, storage and reading the private source are separate. A stopped job can incur a cost. A stale lease can later charge the cap. The reserve marks unresolved exposure and must never be added to actual spend as another paid transaction.

## Route one job

```mermaid
sequenceDiagram
    participant O as Operator
    participant A as Approvals
    participant W as Observer
    participant R as Record reader
    participant J as Attempt journal
    participant F as Fabric1 through MCP
    O->>A: Check and install the complete workspace order
    O->>W: Submit the approved reference
    W->>A: Check order, expiry and charge limits
    W->>R: Look up a job by subject
    R-->>W: Return an independent retained record
    W->>F: Verify the work_project contract
    W->>A: Check for withdrawal or replacement
    W->>J: Reserve project, task and attempt once
    W->>F: Claim with timedGuard
    F-->>W: One current read-only lease
    W->>F: Report the original reading
    F-->>W: Project acknowledgement
    W->>J: Retain a receipt without raw values
    W-->>O: Return the receipt
```

The order file binds its canonical contents to a `fho_` reference. It names a single project, version, timing study, installation review, task, attempt, round, seat, model path, setting unit, clock, charge limit and absolute expiry. Anyone can compute a reference. Only the trusted approval store can admit it. An observer authenticates separately. A project service checks authorization on each call.

The lookup file contains the exact `subject`. A record source gets no requested setting value, schedule, project input, token or task prompt. An approved producer binds its original observation to that subject. `issued` and `arrived` are ticks from the model clock. `issuedAt` and `before` on the order are Unix milliseconds. Earlier evidence can be appropriate for a retrospective review. The order expiry limits dispatch and the private runner’s reports. It does not date the underlying event.

```js
const record = {
  format: "fabric1.observed-job.v1",
  subject: lookup,
  evidence: acquisition.opaqueReference,
  issued: acquisition.launchTick,
  arrived: acquisition.completionTick,
  value: acquisition.measuredSetting
}
```

Use a short unique opaque acquisition reference. Never include raw prompts, a URL with credentials, customer data or unapproved circuit identifiers. The acquisition service must authenticate its source and retain the original with the required chain of custody. Duplicate references are refused within a project. Unknown fields, duplicate JSON keys, wrong attempts, changed units and invalid numbers fail closed. A real wrong setting or missed timing window must be reported unchanged. Fabric1 records the failure instead of suppressing it.

## Keep authority narrow

Use [the observer skill](../../src/skills/run-handoff-observer/SKILL.md) with a dedicated service identity for each independent seat. A direct grant must be MCP only, `work_project` with `runs:write`. For Admetos, the organization, installed service, signed exchange and covering mandate must be ready. The gateway’s filtered discovery cannot prove that the principal has no other authority. Check the principal independently.

The Worker service and portable runner check the contract against the kit. Assignment verification blocks changed or expanded direct listings. A standalone one-tool listing measured 2,497 bytes, or 663 o200k_base tokens versus 15,734 for all 73 tools. These figures exclude protocol envelopes and calls. The private Worker can dispatch without spending tokens on a model.

The Worker submits only named read-only timed claims and reports. A grant to work on projects can still permit other project operations if stolen. Protect it as a write credential. Project task binding comes from the Worker, reviewed order and server guard. Keep the Worker endpoint private, scope identities to one workspace and revoke unused grants.

## Recover and audit

- A missing record, grant failure or withdrawn approval before a reservation leaves the job unclaimed. Check the source and the order window before submitting the same reference.
- A known successful report has a committed charge and a fingerprint beginning with `for_`. A stopped report also has a committed charge. Use the project to inspect the original contradiction and the retained evidence.
- A missing or contradictory acknowledgement reserves the maximum cost for review. The same reference returns the retained receipt or an explicit journal hold. A different checksum for the same attempt cannot start a second report.
- Compare the workspace order and receipt locally. The optional original record must reproduce the fingerprint. For a recorded job the project must contain the matching ticket, unit, value, times and reference. Project cost can include earlier expired attempts. Check individual charges in the activity ledger if this is a retry.
- A match checks correspondence. It does not authenticate the author, establish the quality of a reading or replace approval. The independent reviewer controls the next round.

## Verify before use

Run the observation order unit suite, database suite, signed gateway integration, compiled Worker exercise and the four viewport tests. The [deployment procedure](../../workers/handoff/README.md) describes the bindings and operational checks. The local exercises use disposable identities and synthetic readings. Production readiness requires a private record source, shared write-once journal, tenant policy, access review and a real monitored canary.
