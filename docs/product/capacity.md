# How many workers would this system need?

Open **Agents → Capacity** and select a version. Enter the expected number and spacing of projects and an on-time target within the system deadline. Use the limits section for staffing and prices. A slot represents one concurrent task for a role and kind. Approvers, workflow executors, read agents and external actions have separate queues. A local field rule needs no worker. Prices are per slot for the batch. Task charges are separate. Avoid counting a reserved worker twice.

The calendar simulates a shared finite fleet, dependencies and each project's parallelism cap. It cycles through reachable paths with equal frequency up to the requested project count. It uses declared service times, task charges and full vote calls. It lets late work finish for measurement. The runtime enforces budgets and deadlines. There is no reservation, provider traffic, staffing change or project launch.

```json
{
  "version": "published_version_id",
  "capacity": {
    "projects": 24, "intervalMs": 10000, "maxSlots": 32,
    "targetMs": 180000, "onTimePercent": 100, "objective": "cost"
  }
}
```

These are arguments for `measure_system`. Use `objective: "wait"` to favor low wait. Supply an optional reservation cap in `slotBudgetMicros` and constraints in `pools` with kind, role, min, max and priceMicros. The inspector shows the full curve and exports JSON. MCP returns a compact report. Limits are 128 projects and 256 slots.

## Reading the results

Starting at the role minimums, add a slot where service time per slot is highest, breaking equal loads by rate. Compare qualifying points along this path. The grid samples at most 131,072 task entries for large searches. A winning point is best among those tested. Other mixes may perform better.

Only the winner faces two further checks, with no reranking. One bunches arrivals together. The other also uses the path with the largest service demand under full retries and 50% slower service. A missed check marks the allocation sensitive. A failed search reports the nearest option if one fits the limits. Even a pass needs review against actual receipt timings, approval delays, provider quotas, cancellation and correlated outages. The tests are scenarios without a statistical guarantee.

## Evidence

[Replay the study](../../scripts/study-capacity.mjs) with `node scripts/study-capacity.mjs`. A slow independent scheduler matched the event calendar on 2,048 synthetic workloads with 144,225 tasks. In [eight conditions](review/capacity-calendar.json) across four examples, seven forecasts reached the nominal target. Every one missed a stress check. For example, the release review with a three-minute deadline reached 24 of 24 on time with 18 slots, six under a burst and zero under the retry stress.
