# Which missing reservations could break a resource limit?

[Try the regional grid](https://docs.admetos.si/pipes/lab#/studio?example=region&view=capacity&panel=proof) · [Check the agent procedure](../../src/skills/verify-reservations/SKILL.md) · [Reproduce the kernel review](../../kernels/resource/README.md)

An installation may look affordable because only some local amounts were entered. **Capacity proof** asks how much of a resource could be used on the busiest permissible schedule. It also finds a smallest set of missing charges that can push the system over its limit.

## Work through two resources in the same system

Open **System studio → Checks → Capacity → Capacity proof**. Choose the regional example. It has 257 installations. Only 73 declare their own amount. The other 184 count as zero locally until you specify a test amount. Every declared value, including a deliberate zero, stays fixed.

| Resource | Declared peak | Limit | Missing charges that can overlap | Peak at 1 kW each | Fewest 1 kW charges to exceed the limit |
| --- | ---: | ---: | ---: | ---: | ---: |
| Regional grid | 1,392 kW | 1,488 kW | 184 | 1,576 kW | 97 |
| Mobile reserve | 348 kW | 378 kW | 46 | 394 kW | 31 |

1. On **Regional grid**, set the test amount to 1. Every group of 96 or fewer additional charges fits. In **Load tree**, 97 charges give district peaks of 394, 394, 353 and 348 kW. Select a district to follow its part of the 1,489 kW total. The parent always holds its own charge.
2. Switch to **Mobile reserve**. A single district uses it at a time. Open **Selected** to see one smallest set of 31. Even the worst 30 reach only 378 kW. More than one district can tie for first. The example picks one.
3. Open **Thresholds**. One installation demanding 31 kW can exceed the reserve. Two can do it at 16 kW each. Three can do it at 11. Select **Try** to replay a row. The table retains only decreases in the amount required. The controlling branch can change.
4. Choose **Last safe**. For this design the joint ceiling is zero. **First over** returns to 1. Values are whole units, so use an appropriate resource unit before drawing conclusions about small charges.
5. Inspect **Missing**. Use **Edit** to declare an amount. Read how many instances use that definition. A constant can differ by installation. Confirm the intended scope and repeat the review after any edit.

The calculation uses the installed design and its current constant bindings. Scenario changes, dynamic load profiles and sampled observations fall outside this review. For replacements of one whole subtree or every occurrence, use [Replacement limits](replacement-limits.md). For shared disturbances, see [Shared conditions](shared-conditions.md).

## Interpret the result

Every local value must be an integer from 0 to 2,147,483,647. Children of an undeclared installation run concurrently. At a concurrent parent their peaks add. At an exclusive parent only a maximizing child contributes. Marking siblings exclusive is an operating assumption. Check the real interlock, concurrency policy or dispatch log.

- **Complete** means every amount is explicit and the declared peak fits.
- **Partial** means the declaration-only calculation fits with at least one omission. The last safe ceiling covers every independent assignment from zero up to it. If even the maximum supported amount fits, there is no first rejected amount.
- **Over** means a permitted schedule is already too expensive. Setting additional local amounts cannot repair that schedule.

The test amount applies independently to each missing charge. `peak` uses the ceiling everywhere. `minimum` counts the fewest positive new charges capable of an overrun. `previous` gives the greatest attainable load using fewer. `replay` is the peak of one actual assignment using that minimum, with all remaining gaps at zero. If there is no failure, `minimum` is null and the replay uses the full assignment. An existing overrun gives a minimum of zero.

### Why dividing the margin can be wrong

Suppose a bay has a budget of 10 and two exclusive operating configurations. The first has 7 fixed units and one gap. The second has no fixed cost and four gaps. Test at 3 per gap. The first reaches 10, even if the other configuration has many gaps. The second needs all four to reach 12. Dividing the margin of 3 by the test amount would suggest a failure with two. No such combination exists.

The [solver](../../src/domain/studio/reservation/pressure.ts) keeps the best declared load for each possible count of simultaneous new charges. For overlapping children it tries the partitions of the count and adds the loads. Exclusive children compete at the same count. A local charge always overlaps. The solver keeps one split per count to recover a witness. It scans every reachable count because switching to a cheaper branch can reduce the base load. For any fixed count, charging each member the entire test amount maximizes demand. A second calculation replays that subset, resolves every choice again and checks each subtree against the bounded engine. A failed check stops the result.

The model admits up to 1,600 parts plus the root, with nesting depth at most 32. The count search uses at most quadratic work in the installed size. Summing these bounded values stays below the exact integer limit in JavaScript. A separate signed 32-bit reduction returns a failure marker as soon as a subtree cannot fit. The exact total still shows the size of the overrun.

## Reproduce a decision

Use **JSON** and **Lean 4** on the same resource and test amount. **Check file** compares the JSON with a fresh export in the current model. It never executes an uploaded file. The rows disclose the numeric tree, order, schedule and local amounts. Keep receipts private for sensitive designs even though names, notes and paths are excluded. The digest binds the input revision, resource index, kernel hash, rows and result. Anyone can create a digest. Authenticate the original separately.

From a trusted checkout with dependencies installed, use a new directory for generated output.

```sh
node scripts/verify-reservation.mjs --example region --pool reserve --amount 1 --write reviewed
node scripts/verify-reservation.mjs --example region --pool reserve --amount 1 \
  --json reviewed/receipt.json --lean reviewed/Reservation.lean
(cd reviewed && lean -j1 -DwarningAsError=true Reservation.lean)
```

For a local system use `--book system.json` in place of `--example region`. For a remote result also pass `--expected` with the complete identifier. The verifier checks the supplied files byte for byte against its reconstruction. Run Lean only on trusted generated code. Lean files can contain executable commands.

Lean 4.36.0 and 4.37.1 were checked with the standalone exports. [Receipt.lean](../../kernels/resource/proof/Receipt.lean) proves that the calculated peak is attainable and bounds every allowed schedule, and that the uniform ceiling covers independent charges. [Pressure.lean](../../kernels/resource/proof/Pressure.lean) computes a separate list of undominated pairs of fixed demand and available gaps. It bounds every completion with a given number of positive new charges. For a positive minimum, the export verifies a failing completion, counts its positive charges, then proves every smaller completion fits. Slow or rejected proofs remain unverified.

[Bridge.lean](../../kernels/resource/proof/Bridge.lean) connects these unbounded totals to the two Pion extractions. The proof covers the encoded arithmetic. It assumes the assembly, schedule and declarations correctly describe reality. The exporter, compilation to native and WebAssembly, the runtime and operational compliance with exclusivity still require separate checks.

## Ask an agent

Grant `systems:read` and only `inspect_assembly`. On the Admetos router use `pipes_inspect_assembly` if the installation exposes it. An unresolved installation permission stops the agent.

```json
{"source":"region","view":"structure","structure":{"reservation":{"pool":"reserve","amount":1}}}
```

Start with the short answer. Request a detail page only if it affects a decision. Include the returned `expected` in `reservation` and choose `show` from `selected`, `missing`, `witness`, `frontier`, `ledger` or `proof`. The last returns file digests without running Lean on the server. Keep `offset` and `limit` at the top level. A new input, test amount or pool requires a fresh receipt. Verification grants no write or deployment authority.

## Repeat the checks

```sh
npx vitest run tests/unit/reservation.test.ts tests/unit/capacity-proof.test.ts
bash kernels/resource/check-receipts.sh
```

The independent small-tree test enumerates assignments for 144 generated installations. The Lean script includes both schedules above, a case with every charge missing, 1,601 installations and totals above Int32. It requires rejection of altered coverage, demand, threshold, minimum, budget, request and a stronger but false minimality claim. The [comparison procedure](../../kernels/resource/README.md) covers both compiler versions.
