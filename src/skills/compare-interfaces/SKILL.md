---
name: compare-interfaces
version: 1.0.0
description: Test replacements across nested systems. Find private steps that break public guarantees and copy compatible event logic into one draft.
triggers:
  - check a substitute for a nested service
  - compare two state machines
  - trace a rejected input
tools:
  - simulate_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Compare interfaces

## When to use

A replacement may hide internal state, refuse a command, lose a reply or spin. Compare finite event behavior before changing an installed protocol. With Admetos use admetos_search and admetos_call with exposed pipes_ names. A direct client needs only simulate_assembly to inspect. Keep the caller, observed boundary and direction explicit.

## Steps

1. For each source request simulate_assembly with interfaces.show positions. Keep instance paths, including the empty root. Use outer limit and offset with next. Skip discovery for known paths.
2. Try `{"source":"desks","interfaces":{"plan":{"reference":"standard","candidate":"express","relation":"peer","visibility":"boundary"}}}`. Optionally set interfaces.other to a second readable version or example ID. A service keeps universally available inputs and limits replies on admitted histories. A peer also preserves possible events and guaranteed availability in reverse. Use expanded to see private events as replies.
3. Send the same plan, other if used, returned expected and one show in interfaces. For a difference request history then trace with side after or before. Offers gives counts for the failure pair. Use pairs and at with offers or states for another observation. The integer pair index starts at zero. Follow next on the same page type. A missing successor in an unfinished search is inconclusive.
4. Diagram returns one reduced state and the events it offers. Use at for another diagram state. Follow takes history, an array of up to 512 exact event IDs, and reports the first impossible event and conditional input indices. An accepted conditional input is an observation. Never infer permission to act. Vector takes a concrete state number from states and the same pair number in at. Select side and page regions to see the full value.
5. Use alternatives to page through sibling positions in the same system. Run a fresh peer summary on the selected candidate. Use review to check all containing systems. Inspect a compact file only when needed. A compatible interface can still have a dangerous implementation or unacceptable performance.
6. Only with an authorized design request and review.copy true, use save_assembly with the original source and patch containing only interfaces with plan and expected. This creates a version with event logic copied from a separate position in the same source. Keep the parent ID. Request a state review, replay timings and operating limits, and obtain human change review. Leave execution and publication separate.

## Done when

Report source IDs, paths, direction, visibility, result and smallest failing history if any. Record unknowns on limits. Give the new version only if requested. The evidence reference is a replay key and grants no access.
