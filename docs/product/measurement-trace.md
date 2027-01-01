# Sensor placement in nested systems

[Open the regional example](https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale&panel=diagnosis) · [Read-only skill](../../src/skills/select-measurements/SKILL.md) · [Shared conditions](shared-conditions.md) · [Independent check](../../scripts/verify-measurements.py)

## Can we tell when the grid is overloaded?

A district shares a reserve and six yards. One grid feeds four districts. Each yard can start in six different loads. The grid has enough capacity for 17,850,625 of the locally viable combinations after shift and demand conditions are applied. One further start passes every local check and requires 1,512 kW on a 1,488 kW grid.

1. Under **Joint capacity → Diagnosis** choose **Trace regional shortage**. Inspect both starts. Replay the target `4738381338321616895` and the passing start `3790705070657293516`. Their 48 installed sensor readings can coincide. The table gives one such reading for each input. Readings may differ from the true values within the specified error.
2. Choose **Test ±2.5 kW**. Every yard now offers a trial east probe. One start draws 9 kW there and the other 14 kW. Exactly 11.5 kW can describe either. Even the full set of 72 candidates cannot guarantee detection.
3. Choose **Test ±2 kW**. The intervals are now disjoint. One east probe in each district suffices. The minimum cost is 12 at a price of 3 per copy. **Replay without** shows a passing alternative that looks identical if that specific measurement is absent. The replay checks the alternative on the original model with all other settings unchanged.
4. Under **Load map**, switch between target and passing starts. Each row partitions the same population across the loads at one installed path. Select a cell for exact counts and the earliest original ID for each nonempty outcome. Shared condition counts include each complete start once.
5. Under **Readings**, inspect the first west sensor. A reading of 9 kW rules out the shortage and leaves 8,788,001 passing starts. A reading of 35 kW leaves 9,062,624 passing starts and the overload. Other starts fail local checks. Applying a reading retains the displayed resource limits, clears trial probes and chooses the first remaining target.
6. Export a study. Opening it checks the book, reruns the study and compares the entire report. Changing a number, selected measurement, input, threshold or witness invalidates the saved identity. The hash establishes reproducibility. It cannot establish authorship.

## Design an investigation

Start with a system containing installed discrete modes. Define any [shared conditions](shared-conditions.md), [resource limits](joint-capacity.md) and trusted readings. A target is an original zero-based combination ID in the selected outcome group. Leaving it blank picks the first such start. Choose capacity misses, local misses, either kind of miss, or unresolved cases. An unresolved case lacks complete checks and is not a demonstrated failure.

**Add trial** covers all copies of a definition or the copies below a selected path. Choose a load input, absolute error in the displayed unit and a nonnegative integer price per copy. The study checks the expected copy count. One trial can offer many candidates. The optimizer pays for the selected occurrences only. An installed sensor and a more precise trial on the same input are distinct candidates. Trial probes cannot replace a reading already supplied.

**Panel** minimizes price, then number of measurements, then path order. Its guarantee covers one target against all passes at the chosen limits. It need not detect other faults or distinguish two passing starts. **Readings** compares all pairs of one target-group start and one pass. It ranks individual unobserved sensors by ambiguous pairs, worst remaining pairs for one possible reading, price and path. **Load map** shows per-installation and condition counts for all outcomes. Adding these counts across installations double counts starts.

If two closed intervals touch, the pair remains ambiguous. The calculation uses finite machine values and the same inclusive comparisons used for replay. Error ranges are independent across inputs. A sensor tied to another by calibration error or common drift needs a separate model. No combination counts or reading frequencies are probabilities. Repeated observations of one channel, feedback, device reliability and hardware feasibility are outside this study.

## How the engine checks the result

The engine splits only containers with independent child dynamics. Each local case enters a sum of alternatives and a product of compatible children. A reverse pass counts compatible contexts for every local case and reconstructs the first original ID using mixed-radix positions. All four outcome totals and first IDs must reconstruct the whole system at every installation. Members of a shared condition must agree on every state total. A sweep over closed endpoints and representable interval interiors finds the distinct sets of compatible local loads.

The optimizer begins without measurements. It asks the passing circuit for a start that could match the target on all selected inputs. If one exists, every valid panel must include at least one measurement with disjoint intervals for that pair. Each such requirement becomes a set of candidate indices. The engine solves an exact minimum-weight hitting set on the collected requirements. A proposal that covers every passing start is optimal because every feasible panel must cover those same requirements. An empty requirement gives a counterexample even with every candidate. The report lists the ordered candidates and zero-based indices for each requirement or a common reading vector. The independent checker enumerates small cases and verifies the regional minimum by district.

Limits include 32 installed plans, 12 trial assignments, 512 candidate channels, 2,048 nonempty reading patterns, 200,000 circuit operations, 256 panel queries and 4,000,000 circuit visits during search. Separate hitting-set and transfer limits apply. Exceeding the search budget yields a lower bound without a recommendation. No target, no passing comparison and an exhausted search are distinct from success. A study can fail before search if the declared scope is too large. Narrow the model or provide justified conditions. Rechecking a smaller population does not certify the original one.

## Agent use

Call `inspect_assembly` with `systems:read`, a pinned source and `view: "structure"`. The following example uses the public regional model. The initial summary binds later detail requests.

```json
{
  "source": "region",
  "view": "structure",
  "structure": {
    "scale": {
      "request": {
        "trace": "held",
        "selectors": [
          {"id":"shift","definition":"yard","count":24,"states":["day","day","night","night","night","night"]},
          {"id":"district1","under":"zone1","definition":"yard","count":6,"states":["low","high","high","low","low","high"]},
          {"id":"district2","under":"zone2","definition":"yard","count":6,"states":["low","high","high","low","low","high"]},
          {"id":"district3","under":"zone3","definition":"yard","count":6,"states":["low","high","high","low","low","high"]},
          {"id":"district4","under":"zone4","definition":"yard","count":6,"states":["low","high","high","low","low","high"]}
        ],
        "panel": {
          "probes": [{"definition":"yard","count":24,"path":"east.load","cost":3,"tolerance":2}]
        }
      }
    }
  },
  "limit": 4
}
```

| `scale.show` | What to request |
| --- | --- |
| `installations`, `basis` | Discover the model without a report or request. For basis choose an installation slot. Check the release identity. |
| Omitted | Count and pin the summary. Use `trace` and omit `panel` to skip selection. |
| `panel` | Inspect the cost, target and selected rows, or the matching pass and common readings. |
| `diagnosis` | Read the target population and ordered sensor rows. Each row gives path, ambiguous pairs, worst remaining pairs and price. |
| `loads`, `condition`, `options` | Set the zero-based slot in installation, condition or ranked sensor order respectively. |
| `panel_proof`, `panel_ledger` | Request a digest, then the numerical circuit for the local verifier when needed. |
| `replay` | Supply an exact string ID from the report. Rerun the whole system at both time steps. |

To read several pages at once, add `include` beside `request` on the summary. Each entry names a read view and optionally its slot, offset and row limit. For example, `[{"show":"diagnosis","limit":2},{"show":"loads","slot":0},{"show":"panel","limit":4},{"show":"panel_proof"}]` returns a ranking, two load rows, the selected panel and the proof digest. Read `included` in order. The entire response shares one source, one study identity and one permission decision. There is no shared cache.

Choose at most four pages. Each defaults to two rows, accepts up to six and may be further limited by the view. The sum of requested limits cannot exceed twelve. Keep the combined extra response within 16 KiB. Large ledgers, replays, drafts and model discovery require separate calls. Use per-page offsets for subsequent views.

For details include the same `scale.request` and the exact `scale.expected` from the summary. Use the outer offset returned as `next`. Never convert a long ID or population to a floating point number. An agent may recommend a change. No call here authorizes deployment, equipment purchase or external work.

## Check the cost claim in Lean 4

The [joint proof](joint-capacity.md) counts passing starts and checks a capacity budget. **Diagnosis → Panel proof** checks a different claim. It uses a compressed family of passing starts. The leaves contain the numeric IDs and prices of measurements whose closed ranges differ from the target without overlap. At a choice the panel must cover both alternatives. At a product it suffices to cover one whole factor. The checker first counts the represented starts.

For a minimum, each necessary group of readings is checked by attempting to distinguish all passes with every candidate outside that group. Failure proves every feasible panel must include one member. A recursive lower bound removes all groups hit by the same measurement before charging again. The proof checks that the chosen readings cover the entire family, that their prices add up and that every covering set costs at least that much. For an overlap the checker verifies that even enabling every candidate fails.

The proof assumes the simulated passing family, channel identities, prices and interval comparisons supplied by the study. It cannot establish that the equipment is accurate or that the model contains every real start. The main search and the independent proof have separate size limits. Large cases may have a search result without a downloadable certificate.

Run the reviewed local checker against a saved study to reconstruct the family and proof. For a numeric tool response, get the digest separately from the proof summary. The ledger path verifies the supplied circuit only. Both paths generate Lean from a fixed preamble and checked data. Never execute a program supplied by a tool or an untrusted export.

```sh
node scripts/check-measurements.mjs saved-study.json
node scripts/check-measurements.mjs panel-ledger.json "$SOURCE_SHA256"
```

Use a reviewed Lean installation on the executable path or set `LEAN`. The example was checked on 4.37.1. The four-district proof counts 17,850,625 passes in a 145-node circuit and checks a lower bound of 12. The 133-node circuit with error 2.5 kW gives a proof of indistinguishability.

## Repeated reads

For a bundled example the MCP server can reuse complete, checked local simulation tables in one process. It retains at most eight tables with a combined key and data limit of 256 KiB per entry. An inline book or saved revision always runs independently, even when it duplicates an example. Filters, prices, shared conditions and the measurement plan are recomputed for each request. A full-system replay still evaluates the unsplit system. Saving or reopening a report runs the checks again.

## Compare tracking runs

Use `node scripts/check-measurements.mjs --emit-ledger saved-study.json > panel.json` with a new file name to reproduce the study and verify the cost or overlap proof before exporting a numeric packet. Read [the local MLflow instructions](../../connectors/mlflow/README.md#compare-measurement-panels) before tracking it. The importer independently checks the count, the price bound and each removal. It also computes the order that minimizes accumulated ambiguity within a fixed set of readings when the subset search fits its work limit.

For the four-district plan, 17,850,625 starts pass. After the first measurement, 274,624 of those could still appear identical to the target. The remaining measurements reduce the count to 4,224, 64 and zero. With the wider error limit even the full set leaves 15 alternatives. This result concerns possible readings of one target and includes no estimate of probabilities.

## Reproduce

Run `python3 -B scripts/verify-measurements.py`. On the smaller model the checker enumerates all 1,296 original starts, compares each pair and checks all 256 subsets of the eight installed sensors. On the regional model it checks a common reading for every sensor, proves the cost bound by district and replays the necessary passing cases. The joint count proof addresses loads and capacity only.

The reverse pass adapts the context-counting idea from [Darwiche, A Differential Approach to Inference in Bayesian Networks](https://arxiv.org/abs/1301.3847) to integer counts and original IDs. The panel search uses the counterexample approach in [Ignatiev et al., Model Based Diagnosis of Multiple Observations with Implicit Hitting Sets](https://arxiv.org/abs/1707.01972). The model assumptions, guards and comparison logic here are specific to Fabric1.
