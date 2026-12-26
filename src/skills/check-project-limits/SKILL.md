---
name: check-project-limits
version: 1.0.0
description: Check every reachable path at declared prices. Identify shared obligations and explain which limit fails before evaluating a release.
triggers:
  - check a combined budget
  - check project limits
  - explain a route overrun
tools:
  - get_system
capabilities:
  - systems:read
---

# Check project limits

## When to use

You have a workspace version and need a read-only check. Use `get_system` directly or `admetos_call` with `pipes_get_system` at the gateway.

## Steps

1. Send version and `envelope: {}`. To test tighter limits add nonnegative integers inside envelope. Use budgetMicros, leases, reviews and actions. One dollar is a million micros. A zero limit is binding for the check.
2. Compare first and funded with total. First uses price ceilings and the fewest votes for success. Funded also covers retries and split votes. Each peak is across all paths and peaks may occur on different paths.
3. Read detail for the returned path. Pass path inside envelope for a specific one-based path. A negative margin is the shortfall. If jointOnly is true, individual exits fit but their union exceeds a limit. Top contributors can be truncated. Check witnessCount. Never relax a limit or remove an approval to make a check pass.
4. When needed, set path and pro to initial or reserve inside envelope to export one case for the offline Systems Pro verifier. This may return a large document. Numbered obligations omit task content but expose topology and limits.

## Done when

Report the release, tested limits, paths above the ceiling and any combined conflict. This estimate cannot authorize spending, guarantee latency or establish answer quality.
