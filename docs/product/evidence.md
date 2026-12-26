# Design evidence

[Back to the product map](README.md) · [Existing systems theory dossier](../research/systems-theory.md)

## Repository review

This is a record of decisions against the 26 December 2026 branch inventory. A commit count against `main` can include changes that have since landed by squash or by a different implementation. A missing path alone is weak evidence of a missing capability.

| Historical line | Evidence and disposition |
| --- | --- |
| Pipes `main` at `e194e7b` | Keep workflow graphs, version pins, run journals, execution rails, models, triggers, loops, corrections, observed paths, billing, admin and agent interfaces. Preserve `pipes_schema_v1` for portable workflows. |
| `claude/intelligent-goldberg-vtoqyn` at `713a5ab` | Looper schema and separate build and compile endpoints. The current builder and portable import validate graph structure. Keep draft and publication distinct. Do not infer permission to execute a generated program. |
| `claude/enterprise-ui-redesign-KLR64` at `a638033` | Retain operator surfaces and dense navigation. The current workspace shares preferences, typography and navigation across graph, list and settings. |
| `claude/audit-codebase-docs-ig8IN` at `b43709d` | CLI command families include capability inspection, graph, templates, comments, memory and MCP. Verify each against today's signed surface. A historical publishing workflow is insufficient evidence that a package is installed or supported. |
| `claude/admetos-platform-exploration-rhl6pw` at `aa7d720` and `claude/sec-pipes-1797537089` at `a564eac` | Check current Accounts, protocol tests, organization checks, controls and migration route before treating a historical difference as a release gap. |
| Earlier bootstrap, HeroUI, eager-curie and loop identification tips | Reviewed in the 14-tip comparison, including the initial workspace branch. Preserve the active design system and loop contract. |
| Orbit `d041c43`, `e3be97c`, `43dc437`, `4969a2e`, `c113b9b` | Compare the compact rail, workspace state, review operations, consented monitoring, graph access, reusable prerequisites and recoverable batches. Preserve the distinction between authorized private work and a sample. |
| Admetos platform `7b600ce` | Cross-check Accounts membership, MCP delegation, event contracts, delivery guarantees, grading, organization graph and site-kit discovery against the platform. Use conformance checks in the sibling checkout before rollout. |
| Poggle `c26504c`, Heat Ray `9296f7d`, Everest `4453282`, Operate `e2cc437` | Preserve local workflow bindings and human decisions. Check [system files](system-files.md) and [procedure transfers](procedures.md) against the source templates and process normalizers. |

## Research translated into checks

| Source | Application | What would invalidate the conclusion |
| --- | --- | --- |
| [ReAct](https://arxiv.org/abs/2210.03629) | Return the current step and approved tools. After an action, read the recorded transition before continuing. | An agent can treat its own text as proof that a tool succeeded. |
| [Graph of Thoughts](https://arxiv.org/abs/2308.09687) | Allow independent work and explicit joins. Validate typed edges, unreachable work and nonterminating regions. | A merge can proceed before its declared prerequisites. Graph reachability alone never establishes business correctness. |
| [Language Agent Tree Search](https://arxiv.org/abs/2310.04406), [AFlow](https://arxiv.org/abs/2410.10762) | Compare bounded scheduling candidates under common scenarios. Confirm a chosen plan separately and retain the candidate costs. | The same results are used to tune and certify a release. The built-in search is bounded and deterministic. It makes no optimality claim. |
| [Automated Design of Agentic Systems](https://arxiv.org/abs/2408.08435) | Reuse immutable components, compare alternatives and retain their lineage for subsequent refinement. | A new version silently changes a prior experiment or grants new tools. |
| [RouteLLM](https://arxiv.org/abs/2406.18665) | Measure the trade between decision quality and cost. Freeze candidate cutoffs and compare the same labeled requests. | A fixed field rule ignores exceptions the agent can use. [Replay seven conditions](thresholds.md) including a shifted policy. |
| [Generalization in Adaptive Data Analysis and Holdout Reuse](https://arxiv.org/abs/1506.02629) | Freeze one selection before consulting confirmation outcomes and check reused fields in a later comparison. | Repeated tuning can overfit. A split within one suite cannot guarantee generalization across suites. |
| [Self-Consistency](https://arxiv.org/abs/2203.11171) | Compare a single decision with repeated categorical votes. | Repeated samples share a failure. The [stress test](voting.md) includes fully coupled errors and distribution shift. |
| [Adaptive Consistency](https://arxiv.org/abs/2305.11860) | Stop as soon as a strict majority is certain or impossible under the call cap. | Early termination changes the outcome of a full panel. Enumerate every three- and five-vote sequence over four labels. |
| [FrugalGPT](https://arxiv.org/abs/2305.05176) | Price corrected decisions, discarded samples and downstream work separately. | A higher accuracy hides more spend per accepted answer or additional execution failures. |
| [DSPy](https://arxiv.org/abs/2310.03714) | Define a measurable task before tuning. Use separate case sets for development and confirmation. | Worker instructions contain grading keys or the next design has seen the final cases. |
| [Reflexion](https://arxiv.org/abs/2303.11366) | Keep observed failures, human corrections and bounded proposals linked to the originating task. | Unreviewed feedback changes a published version or overrides policy. |
| [τ-bench](https://arxiv.org/abs/2406.12045) | Examine repeated success per case, regressions and the cost of inconsistent answers. | A high overall mean hides failures on the same cases. A fixture that only scores answers does not measure every external state transition. |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) | Check ownership and handoffs, early termination, missing evidence and independent verification. Make unresolved effects visible. | A worker's completion alone counts as independent acceptance. |
| [Beyond Process Mining](https://www.vdaalst.com/publications/p599.pdf) | Show observed paths and replay coverage separately from simulated timing and projected reliability. | An unobserved branch counts as a demonstrated success. A structural diagnostic cannot prove soundness for every possible input. |

These sources inform design choices. Local tests and measured results are specific to this implementation. They do not replicate the papers' empirical results.

## Recheck after changes

Run the map coverage test, the workflow editor and import tests, identifier and organization boundary tests, and the [dispatch fixtures](dispatch.md). Regenerate the machine-readable map from `platformIndex()`. Test desktop and compact layouts with a real browser. For platform updates, compare the public manifest to the signed installation and run the sibling Admetos conformance and gateway checks. Store outcomes and failed attempts with the precise build, fixture, issuer and environment. Keep private identifiers, answers and credentials out of the public example.
