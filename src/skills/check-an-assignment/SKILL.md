---
name: check-an-assignment
version: 1.0.0
description: Find skills covered by a grant, compile an exact tool list and check the installed definitions before starting work.
triggers:
  - check my grant
  - delegate a task
  - diagnose a missing tool
tools:
  - list_skills
  - get_skill
capabilities:
  - systems:read
---

# Check an assignment

## When to use

Before dispatching an agent or when an installation changes, confirm the procedure and the tool definitions together. Use the local kit for narrow assignments that cannot list skills. On Admetos, use the exposed pipes_ names.

## Steps

1. For discovery try list_skills with `{"mode":"read","query":"handoff","limit":3}`. Read returns skills whose declared read tools are listed, with the number of other steps omitted. Task requires all declared tools. Continue at next if present. Use get_skill only for the selected procedure.
2. With the matching kit run node client.mjs assign on stdin with `{"mode":"read","skills":["verify-handoffs","check-stability"]}`. Inspect the resulting assignment. Keep one role per assignment. Use task only for an authorized need to change data. Retain the reviewed file under operator control.
3. For direct access a person must create an MCP-only token with the exact tools. For Admetos use the approved gateway, membership and mandate. Run node client.mjs check with the reviewed assignment on stdin and no profile. A blocked result needs review. Missing can mean unavailable or restricted. A definition change requires a fresh compatibility review.
4. Set FABRIC_ASSIGNMENT to the path of that file in the trusted client process. Keep FABRIC_PROFILE unset. Use stdio for the filtered session. Follow the original skill, active quotas and approvals. Stop at any excluded step. Never broaden the grant or send a token in work data.

## Done when

The intended definitions match and the operator has separately approved the actual work. Report the skill names, mode, matched count and blockers. A match cannot verify business inputs, service behavior, role eligibility, resource limits or security approval.
