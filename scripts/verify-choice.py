"""Verify a Fabric1 Pro export with the native Pro Decision Lab and Frontier tools.

Run python3 -B scripts/verify-choice.py FILE --expected fpol_... --bin /path/to/pro/local/bin
with a review ID obtained separately from the matching Fabric1 calculation.
This checks a decision on the exported grid. To check how continuous limits
were obtained, open the original system and verify the Studio review there.
"""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import subprocess
import sys

MAX_BYTES = 16 * 1024 * 1024


def check(condition, message):
    if not condition:
        raise ValueError(message)


def distinct(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "duplicate field")
    return obj


def finite(spelling):
    value = float(spelling)
    check(math.isfinite(value), "nonfinite number")
    return value


def parse(raw):
    return json.loads(raw, object_pairs_hook=distinct, parse_constant=finite, parse_float=finite)


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def run(tool, args, data):
    proc = subprocess.run([str(tool), *args], input=compact(data).encode(),
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=45, check=False)
    check(proc.returncode in (0, 1), "Pro tool failed")
    result = parse(proc.stdout)
    # A valid hold may exit 1. An invalid input has no evidence payload.
    check(isinstance(result, dict) and set(result) == {"payload", "digest"}
          and result["payload"].get("external_action_authorized") is False
          and re.fullmatch("[0-9a-f]{64}", result["digest"]), "Pro did not return evidence")
    return result


def audit(tree, p, prices, limit):
    """Replay the Fabric1 tree with no input other than affordable readings."""
    ledger = []
    positions = {a["name"]: i for i, a in enumerate(p["axes"]) if a["observable"]}
    for row in p["rows"]:
        used, history = set(), []
        fee = wait = 0
        node = tree
        while "probe" in node:
            k = node["probe"]
            check(k in positions and k in prices and k not in used, "invalid reading")
            used.add(k)
            index = positions[k]
            levels = p["axes"][index]["levels"]
            check(set(node["branches"]) == set(levels), "missing branch")
            price = prices[k]
            check((node["cost"], node["delay"]) == (price["cost"], price["delay"]), "price mismatch")
            fee += price["cost"]
            wait += price["delay"]
            check(wait <= limit, "late branch")
            value = levels[row["at"][index]]
            history.append({"probe": k, "value": value, "elapsed": price["delay"]})
            node = node["branches"][value]
        action = node["action"]
        eligible = {a: v[0] for a, v in row["values"].items() if all(x <= 0 for x in v[1:])}
        check(action in eligible, "unsafe choice")
        regret = eligible[action] - min(eligible.values())
        ledger.append(dict(action=action, history=history, wait=wait, fee=fee, regret=regret, loss=regret+fee+wait))
    return ledger


def verify(raw, expected, directory):
    check(len(raw) <= MAX_BYTES, "export exceeds 16 MiB")
    data = parse(raw)
    check(set(data) == {"format", "expected", "review", "evidence"} and
          data["format"] == "fabric1.choice.pro.v1", "unrecognized export")
    check("fpol_" + sha256(data["review"].encode()).hexdigest() == data["expected"] == expected, "review ID differs")
    report = parse(data["review"])
    check(report["format"] == "fabric1.choice.v1" and report["external_action_authorized"] is False, "invalid review")
    evidence = data["evidence"]
    check(set(evidence) == {"problem", "cases", "ledger"} and
          sha256(compact(evidence).encode()).hexdigest() == report["evidence"], "evidence differs")
    p, plan = evidence["problem"], report["plan"]
    check(not any(None in entry for row in p["rows"] for entry in row["values"].values()), "incomplete grid")
    check(plan["kind"] in ("grid", "system"), "unknown plan")
    basis = "replay" if plan["kind"] == "system" else "synthetic"
    packet = run(directory / "decision-lab", ["make", "-", "fabric1", expected, basis], p)
    payload = packet["payload"]
    check(payload["problem"] == p and payload["source"] == expected and payload["producer"] == "fabric1"
          and payload["basis"] == basis, "unexpected decision evidence")
    prices, wait = plan["probes"], plan["max_wait"]
    request = {"operation": "bridge", "caller": "fabric1", "input": {
        "packet": packet, "expected": packet["digest"], "probes": prices, "max_wait": wait}}
    output = run(directory / "frontier-pro", ["-"], request)
    check(output["payload"]["request"] == request, "unexpected Frontier request")
    decision = output["payload"]["result"]["policy"]
    if decision["status"] == "review":
        bound = decision["tree"]["worst"]
        check(decision["fixed"] == report["fixed"] and bound <= p["regret"], "fixed or tolerance mismatch")
        check(bound == max(row["regret"] for row in decision["ledger"]), "Pro replay mismatch")
        status = "ready"
    else:
        reason = decision.get("reason")
        check(decision["status"] == "hold" and reason in ("regret exceeds limit", "infeasible world",
              "indistinguishable constraints"), "no decisive Pro result")
        bound = decision.get("minimum")
        if reason == "regret exceeds limit":
            check(bound > p["regret"], "tolerance mismatch")
        else:
            check(bound is None and (reason == "infeasible world") == (report["blocked"] is not None),
                  "infeasibility mismatch")
        status = "hold"
    check(status == report["status"] and bound == report["upper"] == report["lower"], "optimum differs")
    # Equal optima may have different trees. Test the actual Fabric1 paths.
    ledger = [] if bound is None else audit(report["tree"], p, prices, wait)
    check((bound is None) == (report["tree"] is None) and compact(ledger) == compact(evidence["ledger"])
          and max((row["loss"] for row in ledger), default=None) == bound, "Fabric1 replay mismatch")
    return {"verified": True, "expected": expected, "status": status, "worst": bound,
            "fixed": report["fixed"], "conditions": len(p["rows"]), "paths": len(ledger),
            "decision": packet["digest"], "frontier": output["digest"], "external_action_authorized": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--expected", required=True)
    parser.add_argument("--bin", required=True, type=Path)
    args = parser.parse_args()
    try:
        with args.file.open("rb") as f:
            result = verify(f.read(MAX_BYTES + 1), args.expected, args.bin.resolve(strict=True))
    except (AttributeError, KeyError, IndexError, OSError, RecursionError, ValueError, TypeError,
            OverflowError, subprocess.SubprocessError):
        print("Verification failed. Check the review ID, export and trusted Pro installation.", file=sys.stderr)
        return 1
    print(compact(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
