"""Check operational comparisons against Agent Core Pro and exact rational extremes."""
import json
import sys
from collections import Counter
from fractions import Fraction as F

sys.path.insert(0, sys.argv[1])
from agent_core.review.analysis import comparison

windows = starts = incomplete = unsupported = reversals = 0
worst = 0.0


def check_window(packet):
    global windows, starts
    rows = packet["rows"]
    # Provisional acceptance means the run completed. An explicit correction
    # retracts that status. An open start stays unresolved.
    observed = [({"complete": s in ("delivered", "corrected")}, None if s == "open" else s == "delivered")
                for _, s, _ in rows]
    stats = comparison(observed, "complete")
    kinds = Counter(state for _, state, _ in rows)
    assert stats["true_rejects"] == kinds["failed"] + kinds["canceled"]
    assert [stats["true_accepts"], stats["false_accepts"], kinds["failed"], kinds["canceled"],
            stats["unresolved_rejects"], sum(cost for _, _, cost in rows)] == packet["result"]
    windows += 1
    starts += len(rows)
    return rows


def match(estimate, expected):
    global worst
    error = abs(estimate - float(expected))
    assert error < 1e-12, (estimate, expected)
    worst = max(worst, error)


def settle(rows, maximum):
    return [(g, int(s == "delivered" or (s == "open" and maximum))) for g, s, _ in rows]


for item in json.load(sys.stdin):
    a, b = (check_window(item[key]) for key in ("earlier", "later"))
    n = len(a)
    assert n == len(b)
    present = {g for g, _, _ in b}
    missing = F(sum(g not in present for g, _, _ in a), n)
    match(item["unsupported"], missing)
    gaps = any(s == "open" for _, s, _ in a + b)
    for end in ("low", "high"):
        high = end == "high"
        first = settle(a, not high)
        next_rows = settle(b, high)
        frequencies = Counter(group for group, _ in next_rows)
        successes = Counter(group for group, ok in next_rows if ok)
        # Assign a later conditional rate to every individual earlier start.
        # This calculation never multiplies a floating-point weight and a mean.
        conditional = {k: F(successes[k], f) for k, f in frequencies.items()}
        adjusted = sum(conditional.get(group, int(high)) - ok for group, ok in first) / F(n)
        raw = F(sum(ok for _, ok in next_rows) - sum(ok for _, ok in first), n)
        match(item["adjusted"][end], adjusted)
        match(item["raw"][end], raw)
    reversed_sign = not gaps and not missing and adjusted * raw < 0
    assert item["reversal"] == reversed_sign
    incomplete += gaps
    unsupported += bool(missing)
    reversals += reversed_sign

print(json.dumps(dict(windows=windows, starts=starts, comparisonsWithOpenStarts=incomplete,
                      comparisonsMissingGroup=unsupported, settledReversals=reversals, worstAbsoluteError=worst)))
