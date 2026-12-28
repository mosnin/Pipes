---
name: check-workspace-connections
version: 1.0.0
description: Find which nested routes depend on workspace tools, trace blocked work, test shared losses and identify minimal repairs.
triggers:
  - check workspace tools before launch
  - trace a blocked project
  - count routes after a connection outage
  - recommend the smallest repair
tools:
  - get_system
  - get_project
capabilities:
  - systems:read
  - runs:read
---

# Check workspace connections

## When to use

An Editor wants to check a pinned version or investigate a project. Request only get_system with systems:read for a version. For projects request get_project with both read grants. Never pass credentials or connection IDs.

## Steps

1. Send `{"version":"<id>","connections":{}}` to get_system. For work in progress use get_project with project instead of version. Keep the timestamp and revision. Read open, total, missing, repair and loss. Open means all required tools were available at that check. Review and scheduling still apply.
2. Set connections.show to tools for status or routes for individual paths. Set limit and use next as the next top-level offset. These calls recheck access. If the revision or availability changes, start over.
3. Set connections to `{"show":"steps","path":1}` using the returned route number. Follow from back to a direct cause. For independent closure checking request pro with path. It returns a synthetic case for Systems Pro.
4. Use repairs to find minimal sets that reopen blocked paths. Test a proposal with `{"restore":["slack"]}` or a loss with `{"lose":["gmail"]}`. Never combine a hypothesis with measured evidence.
5. When loss is exact read cut and combinations. Use losses for each outage size, then `{"show":"counts","lost":1}` for surviving route counts. Keep large counts as decimal strings. Counts give no failure probabilities. If limited, use explicit scenarios. Do not treat an unknown check as revocation.

## Done when

Return the version, project revision if present, time, open and total routes, first cause, measured status and smallest useful intervention. A hypothesis grants no access. Recheck after the owner repairs access. Use the work-a-project skill for an authorized lease.
