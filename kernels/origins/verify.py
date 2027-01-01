"""Check Fabric1 origin witnesses, cut bounds and a pinned query, offline.

Usage: python3 verify.py water.txt water.json [--expected fo_...]
Python 3.10+ standard library only. This does not evaluate the supplied model.
"""
import argparse
from fractions import Fraction
from hashlib import sha256
import io
import json
from pathlib import Path
import re

FORMAT = "fabric1.origins.v1"
LIMIT = 16 * 1024 * 1024


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def consume(path):
    require(path.is_file(), "Expected a regular file")
    with path.open("rb") as stream:
        data = stream.read(LIMIT + 1)
    require(0 < len(data) <= LIMIT, "Empty file or file larger than 16 MiB")
    return data


def canonical(value):
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return text.encode("utf8")


def obj(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "Duplicate JSON key")
    return result


def gate(value):
    require(isinstance(value, dict) and set(value) == {"keys", "first", "last"}, "Invalid selection")
    keys = value["keys"]
    require(isinstance(keys, list) and 0 < len(keys) <= 64 and
            all(isinstance(k, str) and 0 < len(k) <= 2300 for k in keys) and
            len(set(keys)) == len(keys), "Invalid selection keys")
    first, last = value["first"], value["last"]
    require(type(first) is int and type(last) is int and 0 <= first < last <= 20000, "Invalid time window")
    return value


def check(certificate, record, expected=None):
    data = json.loads(consume(record).decode("utf8"), object_pairs_hook=obj)
    require(isinstance(data, dict) and data["format"] == FORMAT, "Wrong record format")
    result = data.get("result", data)
    left = gate(result["input" if "result" in data else "from"])
    right = gate(result["output" if "result" in data else "to"])
    require(re.fullmatch("fb_[a-f0-9]{64}", data["balance"]), "Bad balance identifier")
    stream = io.BytesIO(consume(certificate))

    def line(limit=4096):
        row = stream.readline(limit + 1)
        require(0 < len(row) <= limit and row.endswith(b"\n"), "Truncated or oversized row")
        return row[:-1].decode("ascii")

    require(line() == FORMAT, "Wrong certificate format")
    ref = line()
    require(re.fullmatch("fo_[a-f0-9]{64}", ref) and data["id"] == ref, "Record and certificate differ")
    require(expected is None or ref == expected, "Unexpected query ID")
    counts = line()
    require(re.fullmatch(r"[1-9]\d{0,4} [1-9]\d{0,5} (0|-?[1-9]\d{0,3})", counts), "Malformed header")
    n, m, power = map(int, counts.split(" "))
    require(3 <= n <= 60000 and 1 <= m <= 180000 and -1074 <= power <= 971, "Invalid shape or scale")
    cuts = line(n + 1)
    require(len(cuts) == n and cuts.startswith("30") and set(cuts) <= set("0123"), "Invalid partitions")
    side = list(map(int, cuts))
    balance = [[0, 0, 0] for _ in range(n)]
    supply = demand = lower = upper = other_cut = selected_cut = 0
    masks, blocks = [], []
    digest = sha256()
    for index in range(m):
        row = line()
        fields = row.split(" ")
        require(len(fields) == 7 and all(re.fullmatch(r"(0|[1-9][0-9]{0,654})", x) for x in fields),
                f"Invalid integer at row {index}")
        u, v, cap, mark, target, lo, hi = map(int, fields)
        require(0 <= u < n and 0 <= v < n and u != 1 and v != 0 and (u, v) != (0, 1), "Invalid endpoints")
        require((mark == 0 or (mark == 1 and u == 0)) and (target == 0 or (target == 1 and v == 1)),
                "Invalid external selection")
        require(0 < cap and 0 <= lo <= cap and 0 <= hi <= cap, "Capacity exceeded")
        if u == 0:
            require(lo == hi == mark * cap, "Wrong marked input")
            supply += lo
        if target:
            demand += cap
            lower += lo
            upper += hi
        effective = cap if (u != 0 or mark) else 0
        if side[u] & 1 and not side[v] & 1 and not target:
            other_cut += effective
        if side[u] & 2 and not side[v] & 2 and (v != 1 or target):
            selected_cut += effective
        for j, x in enumerate((cap, lo, hi)):
            balance[u][j] -= x
            balance[v][j] += x
        masks.append(str(mark + 2 * target))
        digest.update(f"{u} {v} {cap}\n".encode("ascii"))
        if (index + 1) % 4096 == 0 or index + 1 == m:
            blocks.append(digest.hexdigest())
            digest = sha256()

    require(not stream.read(1), "Trailing content")
    require(all(not any(row) for row in balance[2:]), "Interior flow does not balance")
    require(supply > 0 and demand > 0 and balance[1][1:] == [supply, supply], "Incomplete allocations")
    require(lower <= upper <= demand and supply - lower == other_cut and upper == selected_cut,
            "Allocation and cut bounds differ")
    header = f"{FORMAT}\n{counts}\n" + "".join(blocks)
    ledger = "fl_" + sha256(header.encode("ascii")).hexdigest()
    require(ledger == data["ledger"], "Recorded capacities differ")
    query = [FORMAT, data["balance"], ledger, left, right, "".join(masks)]
    require("fo_" + sha256(canonical(query)).hexdigest() == ref, "Query or arc masks differ")
    scale = Fraction(2) ** power
    for key, volume in (("supply", supply), ("demand", demand), ("minimum", lower), ("maximum", upper)):
        require(type(result[key]) in (int, float) and float(result[key]) == float(volume * scale),
                f"Reported {key} differs")
    return {"checked": ref, "pinned": expected is not None, "ledger": ledger, "binaryExponent": power,
            "minimum": str(lower), "maximum": str(upper), "arcs": m}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("certificate", type=Path)
    parser.add_argument("record", type=Path)
    parser.add_argument("--expected", help="Query ID retained independently when the calculation was made")
    args = parser.parse_args()
    try:
        print(json.dumps(check(args.certificate, args.record, args.expected), separators=(",", ":")))
    except (ValueError, KeyError, TypeError, OverflowError, OSError, RecursionError) as error:
        parser.exit(1, "Check failed. " + str(error)[:160] + "\n")
