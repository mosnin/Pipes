---
name: trace-a-project
version: 1.1.0
description: Find related systems, runs, evaluations and workflows without loading full histories or private task outputs.
triggers:
  - trace work
  - find a blocked dependency
tools:
  - list_projects
  - get_project
  - get_work_graph
  - get_system
  - get_evaluation
  - get_run
capabilities:
  - runs:read
  - systems:read
---

# Trace a project

## When to use

You need lineage or the cause of a delay. Start with an ID or a short list of projects.

## Steps

1. Inspect state, ready, reviews, uncertain, children and budget with `get_project`. Check the deadline.
2. Ask `get_work_graph` for focus `project:ID` and depth 1. Follow launches backwards to the version and child of to runs. Increase depth to 2 only as needed. Other prefixes are system, workflow, evaluation, loop and run.
3. Check more and the recent workspace window before claiming a link is absent. For older records query IDs directly.
4. To check other installed apps, set `admetos: true`, depth 2, limit 5. Both explicit read grants are required. A shared project can have a reference between it and an Orbit record. Treat `off`, `unavailable` and `more` as incomplete. Use only the identifiers returned and resolve them under the caller’s account in the source app. Do not infer access from a link.
5. Separate simulated outcomes from receipts. Verify claims against authorized evidence.

## Done when

Return the smallest useful path, blocker, evidence ID and who can resolve it. Omit inputs, secrets and unrelated records.
