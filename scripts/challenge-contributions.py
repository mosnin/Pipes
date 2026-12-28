"""Direct order histories, with no subset recursion, marginal weights or simulator."""
import itertools
import json
from collections import Counter
from math import isclose, fsum
import sys

count = Counter()


def check(case):
    leaves = sorted(case["paths"])
    table = case["table"]
    masks = case["masks"]
    groups = {"": (1 << len(leaves)) - 1}
    children = {}
    for i, path in enumerate(leaves):
        prefix = ""
        for label in path.split(".") if case["grouping"] == "nested" else [path]:
            target = (prefix + "." if prefix else "") + label
            groups[target] = groups.get(target, 0) | (1 << i)
            children.setdefault(prefix, set()).add(target)
            prefix = target
    rows = {r["path"]: r for r in case["rows"]}
    pairs = {(p["parent"], frozenset([p["left"], p["right"]])): p for p in case["pairs"]}
    assert set(rows) == set(groups) - {""}
    expected = {(p, frozenset(q)) for p, names in children.items() for q in itertools.combinations(names, 2)}
    assert expected == set(pairs)
    trials = {k: [] for k in rows}
    first = {k: [] for k in rows}
    interactions = {k: [] for k in pairs}
    contexts = {k: Counter() for k in rows}
    joint = {k: Counter() for k in pairs}
    visited = set()
    orders = 0
    indices = {name: [i for i in range(len(leaves)) if bit & (1 << i)] for name, bit in groups.items()}

    for ordering in itertools.permutations(range(len(leaves))):
        positions = {value: k for k, value in enumerate(ordering)}
        count["permutations"] += 1
        starts = {}
        for key, items in indices.items():
            start = min(positions[i] for i in items)
            if max(positions[i] for i in items) + 1 != start + len(items):
                break
            starts[key] = start
        else:
            orders += 1
            prefix = [0]
            for i in ordering:
                prefix.append(prefix[-1] | (1 << i))
            visited.update(prefix)
            for path, row in rows.items():
                m = groups[path]
                a, b = prefix[starts[path]], prefix[starts[row["parent"]]]
                trials[path].append(table[a | m] - table[a])
                first[path].append(table[b | m] - table[b])
                contexts[path][a] += 1
            for key, pair in pairs.items():
                x, y = pair["left"], pair["right"]
                a = prefix[min(starts[x], starts[y])]
                p, q = groups[x], groups[y]
                joint[key][a] += 1
                interactions[key].append(table[a|p|q] - table[a|p] - table[a|q] + table[a])

    def near(a, b):
        assert isclose(a, b, abs_tol=1e-10), (a, b)

    assert len(masks) == len(visited) and set(masks) == visited
    assert int(case["orders"]) == orders
    assert case["error"] < 1e-10
    for key, values in trials.items():
        row = rows[key]
        near(row["contribution"], fsum(values) / orders)
        near(row["alone"], fsum(first[key]) / orders)
        assert row["contexts"] == len(contexts[key])
        for label, value in (("low", min(values)), ("high", max(values))):
            edge = row[label]
            base = masks[edge["before"]]
            near(edge["weight"], contexts[key][base] / orders)
            assert masks[edge["after"]] == base | groups[key]
            assert table[base | groups[key]] - table[base] == value
    for key, values in interactions.items():
        pair = pairs[key]
        near(pair["value"], fsum(values) / orders)
        assert pair["min"] == min(values) and pair["max"] == max(values)
        witness = pair["witness"]
        base = masks[witness["start"]]
        near(witness["weight"], joint[key][base] / orders)
        a, b, c, d = (table[masks[witness[k]]] for k in ["start", "left", "right", "both"])
        assert abs(d-b-c+a) == max(map(abs, values))
    count.update(cases=1, orders=orders, rows=len(rows), pairs=len(pairs), settings=len(masks))


for line in sys.stdin:
    check(json.loads(line))
assert count["cases"] == 248
print(json.dumps(count, sort_keys=True))
