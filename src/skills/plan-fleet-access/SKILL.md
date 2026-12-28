---
name: plan-fleet-access
version: 1.0.0
description: Plan MCP roles for a fleet. Compare extra access and context size, check separation rules and export one assignment for review.
triggers:
  - separate reviewers from builders
  - plan fleet grants
  - reduce discovery costs
tools:
  - list_skills
  - get_skill
capabilities:
  - systems:read
---

# Plan fleet access

## When to use

Before distributing work across principals. Use the trusted offline kit. The two read tools are optional for finding procedures. Never include secrets or live task data in a planning file.

## Steps

1. Use one local ID per job. Choose read for inspection, task only for authorized changes. Give unrelated principals or data boundaries different zones. Put independent pairs in apart. Start with zero extra reads. For live enforcement use separate principals, exact grants and project duties.
2. Send the approved request to node client.mjs fleet-plan --brief on stdin. Example input is `{"format":"fabric1.fleet.v1","jobs":[{"id":"timing","mode":"read","skills":["check-timing"]},{"id":"review","mode":"read","skills":["choose-readings"]}],"apart":[["timing","review"]]}`.
3. If blocked, report the minimum role count or required bytes and the obstruction. If bounded, report the limit of 4,096 count combinations per connected component. Identical duties with identical separation rules can count together. Never drop a job, join trust zones or remove a separation rule to get a result.
4. Run fleet-plan without --brief to write a plan. Compare the selected roles, added reads and changes. Send an independent approved request and the saved plan as {"request":...,"plan":...} to fleet-check. This only checks the computation.
5. Run node client.mjs fleet-role JOB with the checked plan on stdin. One assignment covers every listed job for that role. Have the owner approve the actor, exact tools, resources, costs and expiry. Follow check-an-assignment for that grant. Keep a separate check per principal.

## Done when

Every job appears once. State the role count, extra job and read-tool pairs, total descriptor bytes, peak bytes and assumptions. Distinguish a proposed split from enforced identity and live authority.
