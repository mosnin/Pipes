---
name: test-installed-modes
version: 1.0.0
description: Test repeated subsystems together, find shared limit failures and hold observations compatible with any failing combination.
triggers:
  - store a startup plan for repeated use
  - two assemblies pass alone but exceed a shared limit
  - check a reading across several installations
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Test installed modes

## When to use

A reusable definition carries startup cases and layout ranks. Each instance selects independently. Study the enclosing assembly first, including simultaneous demand, common limits and sensor uncertainty. Reading requires only systems:read and inspect_assembly.

## Steps

1. Keep the immutable source and view "structure". Put the query in structure.modes alone. Try source "twin" with {"show":"quote"} for total, tested, work, readings and cost. For custom pages use request {"start":"0","limit":64,"readings":[0,1]}. IDs and start are decimal strings. Limit is at most 128. Readings selects up to eight measures for detail. All limits still run.
2. Omit show for a summary. Repeat the same request with expected from that summary. Inspect show "checks" with id equal to firstIssue or firstConditional. Compare localFailures with otherFailures. A limit missed on both time grids counts twice. Use show "rows", "occurrences", "cases" with at, or "signals" only as needed. Use outer offset for more items. To test the next combinations, set request.start to next from the summary and get a fresh summary. Never combine page decisions into an all-clear.
3. For a complete report only, show "read" with observed keyed by every signal path in native units. Preserve tolerance. Report layouts only on matched. Hold on partial, outside, any possible miss or invalid run. An alternative is a different load combination. Confirm that those loads are possible before any new study.
4. Optional design step with explicit intent to store a rule. First use plan-startup on the source. Preview with show "preview" and edit {"op":"record","request":{},"settings":{},"expected":"fw_…","policy":"fk_…"} using the actual wiring request, settings and receipts. For the example replace request with example "rotation". Omit settings if unchanged from defaults. To clear an installed rule use edit {"op":"remove","path":"beta"}. Review the returned path and checked revision. Only then call save_assembly with the same source and patch {"modes":{"edit":<same edit>,"checked":<reviewed revision>}}. Verify the result id and retest the new source.

## Done when

Return source, report id, covered combinations, assumptions, affected paths and the first conflict or held reading. Distinguish passing scenarios from unambiguous observations. Saving stores a dormant draft and leaves active links alone. No decision activates hardware or authorizes external action.
