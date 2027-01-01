# Compare disturbance responses

[Try two desks](https://docs.admetos.si/pipes/lab#/studio?example=handoff&view=stability&panel=match) · [Agent procedure](../../src/skills/compare-responses/SKILL.md) · [Control stability](switching.md) · [Discrete event interfaces](interfaces.md)

Can another implementation preserve the way a system reacts to change? Connect a candidate in a copy of the whole assembly. Give both designs the same extra unit in a stock. Compare how much the selected readings move from each design’s own unperturbed trajectory. Apply that test across every allowed regime history and every choice of admissible dwell times.

## One desk at a time

In **System studio → Checks → Stability → Compare responses**, Dispatch handoff gives you two disturbances and four readings. The desk first adds capacity in response to its queue, then uses the accumulated capacity to reduce the backlog. The East desk used a gain of 4. The candidate uses 1.5.

| Selected reading | Add one task to East | Add one task to West |
| --- | --- | --- |
| East backlog | 1 shift | Same |
| West backlog | Same | Same |
| East agent pool | Fixed | Same |
| West agent pool | Same | Same |

**Same** means that reading has the same response throughout the allowed histories. **Fixed** means a single regime already distinguishes the response. **1 shift** means that both fixed regimes agree, but at least one path with a single handoff distinguishes them. The count minimizes changes of regime. It does not measure elapsed time.

Select the first cell. In an isolated regime the response at hour one is about +0.368 in either design. At the end of one hour staffing followed by one hour working, the original ends about 2.030 tasks below its baseline and the candidate about 0.169 below its own. In **Test other durations**, try two hours followed by one. A duration shorter than the specified minimum is refused.

For staffing duration s, work duration t and gain g, the East backlog response is

```text
exp(−s−t) (1 − g² s t).
```

Taking a single derivative in each visit at zero gives 1 − g². In **Proof**, the two values are −15 and −5/4. The candidate minus the original is 55/4. The solid and dashed traces show the actual responses at positive times. The derivative can have a different sign or magnitude from the response.

## Replace an installed component

1. Open **Candidate**. Set `east.gain` back to 4 or remove the override. Set `east.pool` to **metered** and run the comparison. A private reporting stage increases the system from four to five states. Its own internal delay has no route back to the selected outputs. All eight responses match.
2. Substitute **slower** in that slot. Its time constant is two hours. The pool differs under a fixed regime. The backlog requires a handoff. Uncheck **Include allowed regime changes** to compare only the installed fixed values.
3. Keep the gain at 4 and select **metered** again. Pair the original `east.pool.offset` with `east.pool.report.offset` in the candidate. This makes the private delay observable and changes the verdict. Export each check separately.

For your own system, add one or more [library entries](architectures.md). The candidate inherits the full outer assembly and all installed siblings. Replacements must have compatible ports, units, clocks, measures, policies and shared resources. A new internal path needs an explicit pairing. Only physical stocks with the same declared unit can be paired. Choose the stock owner when two parts share storage.

The temporary study changes neither the saved assembly nor a project. A new saved version requires its own review. Use the [stability calculation](stability.md) on both systems, the [event protocol check](interfaces.md) for caller behavior, [operating limits](operating-limits.md) for boundary safety and a [reserved evaluation](study-review.md) for service quality. A matched response can conceal a different starting level, offset, private failure mode or instability.

## Recheck the evidence

Choose **Export check** to download a `fabric1.response-check.v1` record. The reference binds the saved source, intervention, input and observation pairing, assumptions, conclusions and column derivations. It omits illustrative durations and sampled traces. If a specific timing matters, retain the durations separately. Open the file against exactly the same system. The verifier rebuilds the equations, reconstructs the columns and checks closure at each depth without repeating the original search. It rejects stale sources, edited results and unsupported permissions. A digest checks consistency. Authenticate the sender separately.

An agent with `systems:read` and `simulate_assembly` can get the summary with one request.

```json
{"source":"handoff","switching":{"compare":{"settings":{"east.gain":1.5},"sources":["east.backlog.offset"],"readings":["east.backlog.offset"]}}}
```

`first` gives input, reading and number of changes. The first two indices start at zero. For another view use the same request, include the returned reference as `switching.expected` and choose `switching.show` from `cells`, `columns`, `witness`, `timed`, `samples` or `file`. Choose `input` and `reading` within `switching` for one pair. Paginate lists with top-level `limit` and `offset`. A file above 20,000 bytes needs a local download or paged evidence. The studio accepts checks up to 512 KiB. No credentials or capabilities transfer with a file.

## What the proof covers

At fixed mode m, either design follows an affine rate equation. Subtracting the unperturbed equation for that same design removes the offset. In paired coordinates, write Dₘ for the block diagonal of the two rate matrices and v for the shared unit pulse. Let h subtract the original reading from the candidate reading.

For visits m₀ through mₖ lasting t₀ through tₖ, the gap is

```text
h exp(Dₖ tₖ) … exp(D₀ t₀) v.
```

Here each D uses the regime of its visit. A mixed derivative at zero replaces each exponential by an integer power of that matrix, including power zero. The gap is analytic. It vanishes identically exactly when every such coefficient is zero. A nonzero coefficient guarantees a difference for some admissible durations because the independently chosen durations above each finite floor contain an open set. This argument does not put zero-duration holds into production. It would require a new argument for exact-duration clocks, synchronized durations, state-triggered switches or resets.

The algorithm starts with a simultaneous pulse in each possible first regime. It closes under the local rate action, then follows allowed handoffs without resetting state. A new column is propagated only if independent of earlier columns in that destination regime. The finite dimension bounds the number of retained columns. Full closure before each new handoff ensures that the first discrepancy uses the fewest handoffs. This uses the forward-space principle in [Kiefer et al., *On the Complexity of Equivalence and Minimisation for Q-Weighted Automata*, Proposition 3.1](https://arxiv.org/abs/1302.2818). The certificate additionally tracks regime and handoff depth.

The proof checker receives predecessor indices, never trusted matrix entries. It independently derives actual columns and verifies, using reverse pivot order, that the span through depth d contains every seed, every local derivative through d and every successor from depth d−1. It checks each selected observation against those columns. A missing visit, wrong link, late coverage or altered report cannot count as a match.

Linearity also covers sums of the selected pulses and identical additive stock-rate disturbances by superposition, with a shared history and fixed dynamics. There is no claim for arbitrary feedback policies that choose different regimes, nonlinear rates, pipeline delays, table lookups, changing clamps or direct measurements of non-stock variables.

## Verification and limits

- Up to eight regimes, eight disturbances, sixteen readings, 64 states across both designs and 896-bit reduced fractions. Each exact pass has a bounded work allowance. An incomplete comparison gives no verdict.
- A separate interval calculation illustrates a selected path of at most 32 visits. It uses outward-rounded dyadic arithmetic for the matrix exponential. Only a final difference interval excluding zero establishes separation at that timing. Otherwise the analytic witness still applies. Plots use approximate midpoints. Before the first possible difference, the proof establishes equal readings. The graph intersects their enclosures and shows an exact zero gap. At later times, an interval that includes zero and other values is marked **Unclear**. In `samples` this sets `unresolved` to true. Treat the reported midpoint as illustrative.
- Run `python3 scripts/verify-response.py` with Node 22+, repository dependencies, SymPy, NumPy and SciPy. The independent computation propagates observations backward. It checks 325 design pairs, 1,751 input and output pairs, 4,560 fixed comparisons, paths requiring up to seven changes and 4,080 samples in 240 illustrative traces.
- Run `lean -DwarningAsError=true kernels/structure/Response.lean` with Lean 4.37.1. Eight results cover the abstract paired-vector relation and least distinguishing depth. The analytic extension, parser, arithmetic, simulator and user interface remain separate checks.
