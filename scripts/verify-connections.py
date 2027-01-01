"""Compare one or more redacted Fabric1 route cases to a trusted Systems Pro checkout."""
import argparse
import json
from pathlib import Path
import sys


def verify(row, compose):
    if (row.get("basis") != "synthetic" or row.get("external_action_authorized") is not False
            or row.get("schema") != "fabric1.connection-case.v1"):
        raise ValueError("Expected a synthetic Fabric1 connection case")
    report = compose.evaluate(row["model"], snapshot=row.get("providers"))
    details = report["details"]
    held = sorted(key for key, node in details["nodes"].items() if node["status"] == "hold")
    expected = row["expected"]
    if (held != expected["held"] or report["external_action_authorized"] is not False
            or (report["status"] == "hold") != bool(held)
            or details["combined"]["known_demand"]["tasks"] != expected["tasks"]
            or expected["tasks"] != len(details["nodes"])):
        raise ValueError("Systems Pro found different holds or counted different obligations")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("--systems-pro", type=Path, required=True)
    parser.add_argument("--summary", action="store_true")
    opts = parser.parse_args()
    if opts.fixture.stat().st_size > 8_388_608:
        raise ValueError("Split cases into files under 8 MiB")
    cases = json.loads(opts.fixture.read_text(encoding="utf-8"))
    if not isinstance(cases, list):
        cases = [cases]
    if not 1 <= len(cases) <= 512:
        raise ValueError("Supply 1 to 512 cases")
    scripts = opts.systems_pro.resolve(strict=True) / "scripts"
    if not (scripts / "compose.py").is_file():
        raise ValueError("Select a trusted Systems Pro checkout")
    sys.path.insert(0, str(scripts))
    import compose
    reports = [verify(row, compose) for row in cases]
    print(json.dumps({
        "checked": len(cases), "held": sum(r["status"] == "hold" for r in reports),
        "tasks": sum(len(r["details"]["nodes"]) for r in reports),
        "external_action_authorized": False,
        **({} if opts.summary else {"reports": reports}),
    }, indent=2))


if __name__ == "__main__":
    main()
