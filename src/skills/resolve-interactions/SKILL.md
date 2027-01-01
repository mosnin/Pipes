---
name: resolve-interactions
version: 1.0.0
description: Diagnose interactions between concurrent system edits and find low-cost sets of changes to withdraw.
triggers:
  - find conflicting combinations of edits
  - preserve priority changes
  - minimize cost of withdrawing edits
tools:
  - inspect_assembly
capabilities:
  - systems:read
---

# Resolve interactions

## When to use

Two drafts work independently but violate a shared limit, enable a new event sequence or change a response when combined. Work in the authorized workspace. The result proposes field choices for a new review. It carries no approval or write access.

## Steps

1. Call inspect_assembly with source set to the common base ID, view set to structure and structure.merge set to {left,right}. Keep the returned stamp. Resolve direct conflicts with picks as in merge-systems. After each change read a new summary and pin expected. Practice with {"source":"research","view":"structure","structure":{"merge":{"sample":"teams"}}}.
2. Set show to menu inside merge. Keep the same stamp, expected, picks and scenario. Read only needed pages via outer offset and limit. Active edits have stable IDs within these inputs. Omitted edits stay locked. Defaults cover up to four automatic one-sided field changes. Confirm these match the intended scope.
3. Set show to alternatives. Optionally pass search inside merge, for example {"checks":["events"],"groups":[{"edits":["c2"],"cost":4},{"edits":["c5"],"cost":1}]}. Each of up to eight groups holds one to 32 distinct edit IDs. Set a positive whole withdrawal cost up to 1000000. Choose available checks from capacity, settings, events, signals and targets. A withdrawal restores base fields in both requests and the combined version.
4. Read the summary first. Report best as minimum only for status minimum. Report lower if known, unresolved counts, tiedComplete and the selected checks. Incomplete leaves possible improvements. Impossible rules out the tested domain of valid combinations. Never assume failure persists as edits are added. For details include reference with the same inputs and use show equal to options, interactions or trials. A cleared_by group clears one check for that case only.
5. To evaluate the first proposal, use review_picks as picks on the original inputs and stamp. Remove search, expected and reference. Read the new summary against both original drafts, including removed intentions. Escalate new warnings for review. A passing proposal cannot authorize a save or outside action.

## Done when

Identify the locked scope, chosen checks, unresolved evidence and proposed edits. Give the new review reference separately. Retain system details and version identifiers only within authorized storage.
