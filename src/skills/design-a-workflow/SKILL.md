---
name: design-a-workflow
version: 1.1.0
description: Turn a process into a working Pipes draft, trace its branches and prepare it for human review.
triggers:
  - make a workflow
  - turn this into a process
  - new workflow
tools:
  - list_templates
  - create_workflow_from_template
  - export_workflow
  - edit_workflow_graph
  - validate_workflow
  - create_workflow_version
  - add_comment
capabilities:
  - templates:read
  - templates:instantiate
  - schema:read
  - graph:write
  - validation:read
  - versions:write
  - comments:write
---

# Design a workflow

## When to use

Use this skill for one process with decisions and review gates. For parallel work across several processes, use compose-a-system.

## Steps

1. Specify the input, observable finish line, performers, branch outcomes, side effects and conditions requiring human review. Keep private examples out of the draft.
2. Use `list_templates` to find the closest structure. Call `create_workflow_from_template` once. Record the returned ID. Continue only on that new draft.
3. Inspect `export_workflow` once. Keep the step and pipe IDs locally. Save a checkpoint with `create_workflow_version` before removals.
4. Call `edit_workflow_graph` with the systemId and one action at a time. Use `addNode` with type, title and description, `updateNode` with nodeId, and `addPipe` with fromNodeId and toNodeId. Remove superseded connections with `deletePipe` and pipeId. Prefer outcome labels and explicit HumanApproval steps. On a timeout, inspect the graph before retrying a write.
5. Call `validate_workflow` with systemId and paths set to true. Resolve invalid ports, unintended unreachable steps, cycles without an exit and any action reachable without required review. To trace a branch, supply its pipe ID in `pipe`. Check `missing` for paths outside the bounded examples. Structural coverage cannot verify predicates, external calls, permissions or answer quality.
6. Save a version. Use `add_comment` to identify the draft, known gaps, and acceptance cases for both success and failure. Send the owner the link for review.

## Rules

- Do not change another workflow, self-approve, publish or run live actions.
- Put a human approval before sending messages, moving money, deleting data or taking other irreversible actions. Review tools embedded in ordinary steps too.
- Stop on missing authority or ambiguous input. State exactly what remains.

## Done when

A versioned draft and a concise validation summary are ready for review. List any untested paths explicitly.
