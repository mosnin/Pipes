#!/usr/bin/env python3
"""Verify an exported Fabric1 joint allocation or conflict using Python 3.

Usage: python3 scripts/verify-joint.py < certificate.json
Only the included linear inequalities are checked. Use the replay file in
Fabric1 to rebuild them against the original system. Neither check grants
access, confirms the source of a file, or permits actuation.
"""
from fractions import Fraction
import json
import re
import sys


def require(test, message):
    if not test:
        raise ValueError(message)


def number(raw):
    require(isinstance(raw, str) and len(raw) < 550 and
            re.fullmatch(r"-?[0-9]{1,270}(/[1-9][0-9]{0,269})?", raw), "invalid fraction")
    value = Fraction(raw)
    require(str(value) == raw, "non-canonical fraction")
    return value


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate key")
    return result


def verify(data):
    require(data["format"] == "fabric1.joint-certificate.v1" and
            data["external_action_authorized"] is False, "wrong format")
    names, source = data["controls"], data["rows"]
    n = len(names)
    require(isinstance(names, list) and all(isinstance(k, str) for k in names)
            and 1 <= n <= 48 and len(set(names)) == n, "invalid controls")
    require(isinstance(source, list) and 1 <= len(source) <= 4096, "invalid row count")
    require(len(set(r["id"] for r in source)) == len(source), "repeated row")

    def vector(raw):
        require(isinstance(raw, list) and len(raw) == n, "wrong dimension")
        return list(map(number, raw))

    def dot(a, x):
        return sum(k * v for k, v in zip(a, x))

    rows = [(vector(r["a"]), number(r["b"])) for r in source]
    c, result = vector(data["costs"]), data["answer"]
    feasible = result["status"] == "optimal"
    require(feasible or result["status"] == "infeasible", "unknown claim")
    terms = result["dual"]
    require(isinstance(terms, list) and len(terms) <= n + 1, "invalid support")
    seen = set()
    balance = c.copy() if feasible else [Fraction(0)] * n
    value = Fraction(0)
    for term in terms:
        i = term["row"]
        require(type(i) is int and 0 <= i < len(rows) and i not in seen, "invalid row")
        seen.add(i)
        scale = number(term["multiplier"])
        require(scale > 0, "nonpositive weight")
        normal, b = rows[i]
        for j, k in enumerate(normal):
            balance[j] += k * scale
        value -= scale * b
    require(not any(balance), "coefficients did not cancel")
    if feasible:
        x = vector(result["x"])
        require(all(dot(a, x) <= b for a, b in rows), "allocation violates a row")
        require(dot(c, x) == number(result["cost"]) == value, "primal and dual differ")
    else:
        require(value == number(result["gap"]) > 0, "no strict contradiction")
    return {"verified": result["status"], "rows": len(rows), "terms": len(seen),
            "cost" if feasible else "gap": str(value), "external_action_authorized": False}


if __name__ == "__main__":
    try:
        limit = 8 * 1024 * 1024
        raw = sys.stdin.buffer.read(limit + 1)
        require(len(raw) <= limit, "file too large")
        print(json.dumps(verify(json.loads(raw, object_pairs_hook=unique))))
    except (KeyError, TypeError, ValueError, RecursionError, ArithmeticError):
        sys.exit("Invalid joint certificate")
