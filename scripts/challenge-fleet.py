"""Independently enumerate small fleet partitions. No planner calls or grant issuance."""
import itertools
import json
import sys
from collections import Counter
from functools import lru_cache
from pathlib import Path

catalog = json.loads(Path("integrations/fabric1/catalog.json").read_text())
skills = catalog["assignments"]["skills"]
tools = catalog["assignments"]["tools"]
counts = Counter()


def encoded(x):
    return len(json.dumps(x, separators=(",", ":"), ensure_ascii=False).encode())


weights = {d["name"]: encoded(d) for d in catalog["descriptors"]}
assert all(tools[t]["bytes"] == b for t, b in weights.items())


@lru_cache(None)
def partitions(items):
    if not items:
        return [()]
    first, tail = items[0], items[1:]
    result = []
    for parts in partitions(tail):
        result.append(((first,),) + parts)
        for j, group in enumerate(parts):
            result.append(parts[:j] + ((first,) + group,) + parts[j+1:])
    return result


def check(q, answer):
    jobs = q["jobs"]
    limit = q["limits"]
    names = [job["id"] for job in jobs]
    indices = tuple(range(len(jobs)))
    apart = {frozenset(row) for row in q["apart"]}
    rights = []
    classes = []
    for job in jobs:
        all_tools = {t for skill in job["skills"] for t in skills[skill]["tools"]}
        writes = {t for t in all_tools if tools[t]["effect"] != "read"}
        used = all_tools if job["mode"] == "task" else all_tools - writes
        grants = {k for t in used for k in tools[t]["needs"]}
        if "systems:write" in grants:
            grants &= {"systems:write", "memory:private", "connections:secrets"}
        rights.append(used)
        classes.append((job["mode"], job["zone"], frozenset(used & writes), frozenset(grants)))

    @lru_cache(None)
    def score(group):
        if len(group) > limit["perRole"] or len({classes[i] for i in group}) > 1:
            return
        if any(frozenset((names[i], names[j])) in apart for i, j in itertools.combinations(group, 2)):
            return
        if len({s for i in group for s in jobs[i]["skills"]}) > 8:
            return
        merged = set.union(*(rights[i] for i in group))
        weight = 1 + sum(1 + weights[t] for t in merged)
        extra = [len(merged - rights[i]) for i in group]
        if len(merged) <= 24 and weight <= limit["bytes"] and max(extra) <= limit["reads"]:
            return sum(extra), weight

    def key(metric):
        n, extras, total, peak = metric
        order = (extras, total) if q["priority"] == "access" else (total, extras)
        return (*order, peak, n)

    def best(subset):
        costs = {}
        for parts in partitions(subset):
            counts["partitions"] += 1
            data = [score(g) for g in parts]
            if None in data:
                continue
            extras, weights_ = zip(*data)
            n = len(parts)
            record = (n, sum(extras), sum(weights_), max(weights_))
            if n not in costs or key(record) < key(costs[n]):
                costs[n] = record
        return costs

    def metric(row):
        return tuple(row[x] for x in ["roles", "extra", "bytes", "peak"])

    counts[answer["status"]] += 1
    assert answer["external_action_authorized"] is False
    too_large = [i for i in indices if score((i,)) is None]
    if too_large:
        assert answer["reason"] == "bytes"
        assert names.index(answer["obstruction"][0]) in too_large
        return
    options = best(indices)
    assert answer["minimum"] == min(options)
    assert [metric(x) for x in answer["options"]] == [options[k] for k in sorted(options)]
    allowed = [value for n, value in options.items() if n <= limit["roles"]]
    if allowed:
        assert answer["status"] == "ready"
        assert metric(answer["selected"]) == min(allowed, key=key)
        seen = []
        added = total = peak = 0
        for role in answer["roles"]:
            group = tuple(sorted(names.index(item["id"]) for item in role["jobs"]))
            seen.extend(group)
            e, b = score(group)
            added += e
            total += b
            peak = max(peak, b)
            expected = set.union(*(rights[i] for i in group))
            assert role["assignment"]["mcpTools"] == sorted(expected)
            assert role["assignment"]["changes"] == sorted(classes[group[0]][2])
            for row in role["jobs"]:
                assert row["added"] == sorted(expected - rights[names.index(row["id"])])
        assert sorted(seen) == list(indices)
        assert (len(answer["roles"]), added, total, peak) == metric(answer["selected"])
    else:
        counts["role_obstructions"] += 1
        assert answer["reason"] == "roles" and "roles" not in answer
        subset = tuple(sorted(names.index(x) for x in answer["obstruction"]))
        assert min(best(subset)) > limit["roles"]
        # A feasible grouping remains feasible after deleting jobs.
        # Check every subset with one less member, including other jobs.
        for smaller in itertools.combinations(indices, len(subset) - 1):
            assert min(best(smaller)) <= limit["roles"]


for line in sys.stdin:
    item = json.loads(line)
    counts["cases"] += 1
    assert counts["cases"] == item["id"]
    try:
        check(item["q"], item["result"])
    except Exception:
        print("Disagreement in case", item["id"], file=sys.stderr)
        raise
assert counts["cases"] == 2914
print(json.dumps(dict(counts), sort_keys=True))
