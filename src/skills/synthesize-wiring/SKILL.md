---
name: synthesize-wiring
version: 1.0.0
description: Search typed signal connections, test each layout across loads, trace feedback and save one checked system draft.
triggers:
  - choose signal connections for a nested system
  - find which locks force a layout
  - compare feedback across candidate layouts
tools:
  - inspect_assembly
  - save_assembly
capabilities:
  - systems:read
  - systems:design
---

# Synthesize wiring

## When to use

A parent contains reusable components with open, typed signal inputs and outputs. Each selected input needs one source. This search keeps existing wires and instance settings. It does not connect material ports.

## Steps

1. Send inspect_assembly with source, view "structure" and structure {"wiring":{}}. Try source "yard" for the cooling problem. All indices are zero based. To build a request, first ask for show "ports" with optional scope, or "readings" without scope. Use offset and limit outside structure. Skip blocked sockets and aliases.
2. In wiring.request set scope to one occurrence, sources and targets to ordered lists of 1–12 sibling port paths relative to it. Each output serves at most one selected input unless listed by index in broadcast. Use lock and exclude pairs [target,source]. Give up to five loads as maps of absolute setting paths to values. Nominal runs automatically. Optional objective is {"reading":3,"direction":"min"} or use "max" for a floor.
3. For concurrent workers partition [0,total) with request.start and limit up to 128. Follow next if the compute bound shortens a page. Without start the search spreads trials across the legal space. Keep the same source and rules. Count only distinct contiguous tested ranks toward coverage. Keep the exact request and expected per page.
4. On shortage, inspect the returned inputs and available sources. Only share outputs if permitted by the system. Otherwise change the rules or sockets and begin again. With results request show "rows" or "choices" only if needed. Set expected and repeat the request. For a single tested rank use "links", "tests", "explain" or "circuits". For "steps" add loop from circuits. Signs describe the nominal run. No result proves continuous safety.
5. For a pass, inspect with show "preview", rank, expected and the exact request. Preserve checked. Only when asked to save and granted systems:design, send save_assembly on the original source with patch.wiring containing request, rank, expected and checked. Omit request throughout for defaults. Reinspect if identities differ. Never authorize actuation or deployment from a study.

## Done when

Report source, tested coverage, ranking rule, limiting load and any unresolved cases. Include the report ID, rank and checked draft ID if saved.
