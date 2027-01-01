# Can one cause disable two sites?

[Model repairs over time](repairs.md) · [Open the sample in Fabric1](https://docs.admetos.si/pipes/lab#/studio?example=inference&view=reliability) · [Guide](https://docs.admetos.si/pipes/reliability) · [Agent procedure](../../src/skills/analyze-reliability/SKILL.md)

A request may run at either site. Each site has its own power and three independent replicas. It needs at least two replies. Routing is required for every request. Both sites also use the same identity service. The service, sites and replicas are nine system instances built from three definitions.

For this illustrative demand the failure limit is **0.15% per request**. Treating the site outcomes as independent would predict a pass. Preserving their shared dependency reverses the decision.

| Assumption | Probability of failure | Meets limit |
| --- | ---: | --- |
| Incorrectly duplicate identity across two sites | 0.14645% | Yes |
| One identity dependency | 0.33811% | No |
| Identity always available for this request | 0.13839% | Yes |
| Identity outage observed | 100% | No |
| Identity fallback for five cost units | 0.14837% | Yes |
| Identity fallback and independent ingress for nine units | 0.06841% | Yes |

All probabilities and costs are examples, including the safeguards. A real study needs a mission definition, data owners, a common exposure basis, an argument for independence and a review of uncertainty. Correlated traffic, repair queues, fault duration and time ordering require additional models. Operational uptime needs measured attempts and durations.

## Structure and meaning

```mermaid
flowchart TB
  down["Request fails if either input occurs"] --> ingress["Routing outage"]
  down --> both["Both sites lost"]
  both --> east["East site unavailable"]
  both --> west["West site unavailable"]
  east -.-> identity["Identity outage"]
  west -.-> identity
  east --> ep["East power"]
  west --> wp["West power"]
  east --> eq["At least two east timeouts"]
  west --> wq["At least two west timeouts"]
  eq --> er["Three east replicas"]
  wq --> wr["Three west replicas"]
```

A definition may publish one failure outcome. A parent gate accepts a local identifier or a direct child's `instance.failure` output. Separate instances of the same definition have independent basic events by default. Matching shared IDs explicitly refer to **one Boolean event** anywhere in the book. Their mission, probability and safeguard must agree. Matching probabilities alone imply nothing about independence. A shared event can contribute to several distinct votes. The consequence is correctly counted even when the same dependency appears at different depths.

The following complete site declaration assumes a failure output on each of its three child replicas. The same site definition is mounted twice.

```json
{
  "basis": "One inference request at peak load",
  "top": "unavailable",
  "events": [
    {"id":"access","name":"Identity outage","probability":0.002,"shared":"identity","mitigation":{"name":"Independent identity fallback","cost":5,"probability":0.0001}},
    {"id":"power","name":"Power loss","probability":0.015,"mitigation":{"name":"Independent feed","cost":3,"probability":0.004}}
  ],
  "gates": [
    {"id":"quorum","name":"Quorum lost","threshold":2,"inputs":["alpha.failure","beta.failure","gamma.failure"]},
    {"id":"unavailable","name":"Site unavailable","threshold":1,"inputs":["access","power","quorum"]}
  ]
}
```

See the [complete assembly](../../src/domain/studio/examples/inference.ts). Healthy throughput is a separate calculation in the same book. It gives 30 jobs per second of spare capacity on one healthy site. It makes no statement about timeouts under saturation.

## Reproduce the calculation

1. For independent replica failures with probability `p = 0.04`, a site loses quorum with probability `q = 3p² − 2p³ = 0.004672`.
2. Conditional on identity working, the probability of losing a site is `s = 0.015 + 0.985q = 0.01960192`. Conditional site outcomes are independent in this example.
3. Let `a` be routing loss and `b` identity loss. The request fails with probability `1 − (1 − a)(1 − b)(1 − s²)`. Substitute 0.001 and 0.002, then 0.0002 and 0.0001 for the combined proposal.
4. Review coverage. The two single points are routing and identity. A joint loss of both power sources is the single minimal pair. Six triples combine a power loss and two timeouts at the other site. Nine groups of four lose both quorums. Minimal sets can overlap, so their joint probabilities cannot be summed.
5. Compare a forced failure with prevention of the same cause, keeping all other distributions fixed. This difference is Birnbaum importance for a monotone model. Multiplying by the current probability gives removable risk under perfect prevention. Combinations require joint evaluation.

The implementation compiles gates to a reduced ordered binary decision diagram. A weighted pass calculates failure and success separately. A second pass propagates reach probabilities to evaluate sensitivity. A separate zero-suppressed diagram describes the minimal sets. Its low branch keeps minimal sets when the event is absent. Its high branch keeps minimal sets when present only if they do not already trigger the low branch. Counts by size use integer arithmetic. The tool can skip whole families before reading a page.

## Run with an agent

Use `inspect_assembly` with a read grant. Replace the example name with a saved ID for an investigation. Keep every page on that ID.

```json
{"source":"inference","view":"reliability","risk":{"budget":9}}
```

| Input | Use |
| --- | --- |
| `path` | Select one mounted subsystem. The default is the root. |
| `risk.section` | Request summary, coverage, causes, gates, cuts, options or model. Coverage separates included scopes, omitted branches and unused declarations. |
| `offset`, `limit` | Page sections from zero. The general inspection interface accepts up to 40 rows and offsets through 100,000. Counts of minimal sets are decimal strings. |
| `risk.working`, `risk.failed` | Fix basic causes using the exact keys returned. These are hypothetical states. They do not infer root cause from an observed gate. |
| `risk.mitigated` | Preview residual probabilities. Do not also fix the same event. |
| `risk.budget` | Search for additional safeguards up to a total integer cost. Check `complete` before claiming an optimum. |

For an authorized revision use `save_assembly`. A shared change affects all occurrences and is charged its declared cost once, even if a single branch was inspected. An ordinary key isolates the affected paths before changing them. A commit accepts at most 32 distinct keys. It consumes the selected mitigation and preserves the original version. Observations never enter that draft.

```json
{"source":"inference","patch":{"mitigate":["ingress","@identity"]}}
```

To author a different failure output give `patch.faults` a declaration or use null to remove one. Set `patch.local` true to isolate an occurrence when editing a reusable definition. Remove references in parents before deleting a published output. Keep the edition, input assumptions, baseline, budget, completeness and resulting revision together. The browser report includes the current page of sets and can include sensitive names. Store the source book with your private evidence for replay. Nothing in this operation installs hardware or changes a running service.

## Limits and evidence

- Only monotone gates are supported. Each gate counts distinct child inputs. Repeated references to one input, cycles, inconsistent shared declarations and mismatched demand bases are rejected. Compiling every mounted declaration includes checks on dormant branches.
- The assembled book allows up to 2,048 failure declarations and 8,192 references. An analyzed outcome can have up to 192 independent sources and 128 levels. Diagrams remain sensitive to variable order. Node and work limits fail the calculation explicitly. The diagram limits a visible neighborhood to 80 nodes. Focus a branch for a closer view.
- The portfolio search checks up to 32,768 affordable subsets with a separate bound of three million decision visits. A partial search can provide an improved design. It cannot establish optimality or infeasibility. The sample checks all 413 affordable subsets at nine units.
- Probabilities use binary floating point. Exact integer set counts do not imply exact real arithmetic. Calculations reject weighted probabilities that underflow completely. Estimates close to a decision boundary merit independent review.
- [Independent tests](../../tests/unit/system-studio-reliability.test.ts) compare all 1,024 proposals to the equations above across every budget. [Truth-table replay](../../scripts/verify-failure-sets.mjs) enumerated 211,012 assignments in 1,024 seeded models. The largest absolute probability or derivative discrepancy was under 4 × 10⁻¹⁵. The stress case has 128 inputs and threshold 64. Its 23,951,146,041,928,082,866,135,587,776,380,551,750 minimal sets occupy 4,160 family nodes. [Recorded results](review/failure-sets.json) include the seed and a page at offset 1,250,000.

```sh
node scripts/verify-failure-sets.mjs > /tmp/fabric1-failure-sets.json
cmp /tmp/fabric1-failure-sets.json docs/product/review/failure-sets.json
npx vitest run tests/unit/system-studio-reliability.test.ts
```

The algorithm draws on R. Bryant's [Graph-Based Algorithms for Boolean Function Manipulation](https://www.cs.cmu.edu/~bryant/pubdir/ieeetc86.pdf) and the [SCRAM technical documentation](https://github.com/rakhimov/scram/tree/2dbff59781d2c9e10e5e62e0bb236e5237f5ebda/doc). Fabric1 implements explicit identical events. Reliability models that split a cause into common and independent components must supply that decomposition and its supporting data.
