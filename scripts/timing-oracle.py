"""Small, deliberately direct reference for the sampled timing operators."""
import json
import sys

# Signed, odd integer ranks preserve strict negation of an inclusive limit.
# All generated input margins are integers in [-6,6].
INF = 101


def value(table, name, tick, side):
    if tick >= len(table[name]):
        return [-INF, INF][side]
    return table[name][tick][side]


def interpret(row, tick, series, table, side):
    def read(key, i=tick, reverse=False):
        return value(table, row[key], i, 1-side if reverse else side)

    op = row["op"]
    if op in ("gte", "lte"):
        margin = (series[row["path"]][tick] - row["limit"]) * (1 if op == "gte" else -1)
        return margin*2 + (1 if margin >= 0 else -1)
    if op == "rise":
        return min(read("input"), -read("input", tick-1, True)) if tick else read("input")
    if op == "not":
        return -read("input", reverse=True)
    if op == "and":
        return min(read("left"), read("right"))
    if op == "or":
        return max(read("left"), read("right"))
    if op == "implies":
        return max(-read("left", reverse=True), read("right"))
    window = range(tick+row["from"], tick+row["to"]+1)
    if op == "always":
        return min(read("input", j) for j in window)
    if op == "eventually":
        return max(read("input", j) for j in window)
    if op == "until":
        return max(min([read("right", j)] + [read("left", k) for k in range(tick, j)]) for j in window)
    raise ValueError(op)


def test(frames):
    samples = narrowed = recordings = 0
    for item in frames:
        earlier = {}
        for case in item["passes"]:
            n = len(case[0])
            recordings += 1
            table = {}
            for row, actual in zip(item["rows"], case, strict=True):
                name = row["id"]
                expected = [[interpret(row, k, item["series"], table, side) for side in (0, 1)] for k in range(n)]
                assert actual == expected, (n, row, actual, expected)
                for old, new in zip(earlier.get(name, []), expected):
                    assert old[0] <= new[0] <= new[1] <= old[1], (old, new)
                    narrowed += 1
                samples += n
                table[name] = expected
            earlier = table
    return dict(programs=len(frames), recordings=recordings, bounds=samples*2, nestedIntervals=narrowed)


if __name__ == "__main__":
    print(json.dumps(test(json.load(sys.stdin))))
