---
name: track-study-evidence
version: 1.0.0
description: Recalculate scheduling decisions from aggregate counts and import a private numeric export into a local MLflow experiment.
triggers:
  - compare scheduling evidence in MLflow
  - verify a held system study offline
  - measure read calls separately from simulated case costs
tools:
  - get_evaluation
capabilities:
  - systems:read
---

# Track study evidence

## When to use

Review a scheduling result without submitting raw work descriptions or record identifiers to a tracker. An existing numeric packet needs no network access. For step size and controller experiments use the simulation evidence importer instead.

## Procedure

1. Use the original mix, shift and comparison count. In Evaluations, open Timing and MLflow evidence and download the numeric file. If the agent already captured a receipt, convert it offline with `node client.mjs metrics < receipt.json > study.json`.
2. For a new read of a saved report use `node client.mjs study --capture < request.json > receipt.json`. Check the workspace, grant and report first. Use a report reference only. A goal, assembly or version without a report can create new records. Keep the receipt private and send no token or version ID to the tracker.
3. From the connector directory run `python import_studies.py study.json --check`. Stop on a mismatch. Check assignments, coverage, comparisons, latest losses and the smallest target margin. Pending work adds no evidence. Separate user-observed call times from simulated times.
4. If authorized to record locally, repeat with `--directory ./review` in place of `--check`. Add `--traces` only when reconstruction is needed. Keep a single writer for each import. Compare assignment ordinals with the private receipt. Never infer live reliability, authorship or permission to ship from a consistent file.

## Example

A five-system batch reserves ten comparisons. With two calls, check two completed assessments and three pending rows. Keep all ten comparisons. Do not merge this evidence with a separate retest that uses a smaller comparison count.

## Done when

Report coverage, failed calls, simulated losses, the weakest margin, and which evidence still needs independent review. Return the local run reference only to authorized operators.
