# Field rules

A decision with two possible outcomes can compare a value inside the project transaction. Use a field rule when the source is structured and its meaning is known. Use a worker when the task requires interpretation. A successful comparison has zero attempts, charges, leases and model calls. Its result is the selected route.

In [the lab](https://docs.admetos.si/pipes/lab#/systems?new=1&example=rule), open **Check invoice amount**. Change **Try an input** to `{"amount":999}`, then `{"amount":1000}`. The first highlights the standard check and the second highlights a request for review. Change the number to a quoted string and the selection disappears. The full graph keeps any undecided branches visible.

To make a new rule, select a read task, open **Branching and merges**, enter two route names and choose **Create branches**. Set **Decision rule** to **Compare a field**. You can use the project input or the output of a required direct dependency. Write the contract in the producer's instructions and acceptance criteria. The first route means match and the second means no match.

## What executes

```json
{
  "name": "Invoice policy",
  "goal": "Prepare an invoice check. Do not pay or contact anyone.",
  "tasks": [
    {
      "id": "threshold",
      "title": "Check amount in whole dollars",
      "kind": "rule",
      "rule": { "field": "amount", "op": "gte", "value": 1000 },
      "routes": ["review", "standard"]
    },
    {
      "id": "large",
      "title": "Prepare a review request",
      "needs": ["threshold"],
      "when": { "task": "threshold", "route": "review" }
    },
    {
      "id": "regular",
      "title": "Check required records",
      "needs": ["threshold"],
      "when": { "task": "threshold", "route": "standard" }
    },
    {
      "id": "report",
      "title": "Record the selected recommendation",
      "needs": ["large", "regular"],
      "merge": ["large", "regular"]
    }
  ]
}
```

Send the object to `draft_system`. To read a previous result, add its task ID to `needs` and set `rule.source` to that ID. An alternative merge input or a scheduling barrier cannot be used as a source. Use a merge task first. Composing a published system remaps its source IDs.

| Value | Operations | Required input |
| --- | --- | --- |
| Text | `eq`, `ne`, `contains`, `startsWith`, `endsWith` | Exact case. Without a path the input is raw text. |
| Whole number | `eq`, `ne`, `lt`, `lte`, `gt`, `gte` | Safe JSON integer. Use integer cents when comparing money. Avoid exponent notation. |
| Boolean | `eq`, `ne` | JSON `true` or `false`. |

A field path such as `items.0.price` reads own properties and zero-based array indices. The maximum path is 16 segments and 192 characters. The parser rejects duplicate keys, ambiguous integers and excessive depth. No JavaScript or template evaluation takes place. A missing field, malformed document or type mismatch stops the project. The failure event carries the task ID. The input stays out of the event ledger.

An active branch cannot bypass an approval that protects an external action. Treat source records as untrusted data. A field rule chooses work and grants no permissions.

## Evidence

The scheduler simulates each reachable outcome to check cost, latency and reliability. It does not estimate how often real inputs match. Register a **Selected route** answer test on the decision to measure the input contract. Use both boundary cases above and separate bad-input tests. Keep later evaluation cases independent.

The local Convex integration test sent eight concurrent copies of a report for each of three inputs, below the threshold, at it and with the wrong type. It verified one accepted report, seven identical replays apart from the replay flag, one downstream choice or a stop, one charge and zero rule leases. It uses a disposable loopback deployment. See [the test](../../tests/unit/cloud-load.test.ts) and [parser and dispatch checks](../../tests/unit/field-rule.test.ts).
