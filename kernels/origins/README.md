# Check a material origin bound offline

The certificate contains two complete allocations of the marked input and two cuts. One cut bounds the amount reaching the selected exits. The other bounds the amount going elsewhere. The selected supply minus this second bound gives the minimum.

## Repeat the checks

Use Python 3.10 or later with its standard library. There are no network calls.

```sh
python3 -B test_verify.py
python3 -B verify.py water.txt water.json --expected fo_7875ff4950c8d113f44853d708ff5f18fdfc8f50fe270861f4ec6d4a04ce4287
python3 -B verify.py water-browser.txt water-browser.json
python3 -B verify.py grid.txt grid.json
python3 -B verify.py motors.txt motors.json
python3 -B verify.py company.txt company.json
```

The ZIP contains assembled examples. In the repository the same checker works with any pair from Studio → Balance → Origins → Export trace and Lean certificate. Replace the filenames and supply the `fo_` identifier from your trusted run using `--expected`. The two inputs may contain sensitive data. Keep them in an access-controlled directory. An agent summary can serve as the JSON file if its query ID matches the exact certificate.

The Python reader checks both complete allocations, the capacity of each cut, the ledger fingerprint, the query masks and the four reported volumes. It ignores descriptive fields, charts, units, and all other JSON metrics. Match the reference to an independent source. A pair of supplied files by itself cannot authenticate the author or the source.

For a separate arithmetic check, use Lean 4.37.1. No additional libraries are required. Read the checker before running it. Only pass numeric exports as standard input.

```sh
lean -DwarningAsError=true Origins.lean
lean -DwarningAsError=true --run Origins.lean < water.txt
```

Lean verifies the general bound theorem and replays the capacity, partition and conservation checks on the supplied graph. It checks the syntax of the ID. Use the Python check for the hash and record binding. Both tools report bounds as integer coefficients times a common power of two. The statement is about the submitted movements under free mixing within each store interval. It does not attest to the model, the completeness of observations, the solver that generated the movements or physical identity.

## Compare two executions

The water and water-browser pairs use the same declared model, settings and windows. A periodic demand term uses a sine. Two JavaScript runtimes differed at the last bits of several capacities. Both satisfy the cut theorem. Their ledger and query IDs differ. Keep each result with its own certificate.

## Numeric format

Line one is `fabric1.origins.v1`. Line two is the query ID. Line three gives vertex count, arc count and binary exponent. Line four has one digit per vertex. The low bit marks membership in the source side of the lower cut, the high bit in the source side of the upper cut. The remaining rows contain tail, head, capacity, input flag, output flag, lower allocation and upper allocation. Source and sink are 0 and 1. Counts include both. All quantities on these rows are nonnegative integers in units of the common scale.

Split the arc rows in order into blocks of 4,096. SHA-256 each block of first-three-column lines, with a single space separator and a final LF on every line. Hash the format line, the counts line (both including LF) and the concatenated lower-case hex digests. Prefix the resulting hex with `fl_`. The query digest covers the format, balance ID, ledger ID, two gates with sorted keys and the per-arc digit string of input flag plus twice output flag. Serialization uses compact UTF-8 JSON with sorted property names. See verify.py for the exact construction.
