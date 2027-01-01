"""Exercise the production policy compiler on deterministic independent grids.

Run from the application root with npm dependencies installed. Supply the
trusted Pro local/bin directory as the single argument.
"""
from collections import Counter
from itertools import product
import json
from pathlib import Path
from random import Random
import runpy
import subprocess
import sys

BRIDGE = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("@/domain/studio/assemble");
const {example}=j("@/domain/studio/examples");
const {assess}=j("@/domain/studio/choice/study");
const {transfer}=j("@/domain/studio/choice/export");
const {metrics}=j("@/domain/studio/choice/metrics");
const a=assemble(example("drift"));
for(const plan of JSON.parse(readFileSync(0,"utf8"))){
  const r=await assess(a,plan);
  console.log(JSON.stringify([r.record.expected,transfer(r),metrics(r)]));
}
"""


def study(i, rng):
    n = rng.randrange(1, 6)
    axes, prices = [], {}
    for j in range(n):
        key = "sensor"+str(j)
        levels = ["level"+str(k) for k in range(3 if j < 2 and rng.randrange(2) else 2)]
        observed = bool(rng.randrange(4))
        axes.append(dict(name=key, levels=levels, observable=observed))
        if observed and rng.randrange(6):
            prices[key] = dict(cost=rng.randrange(6), delay=rng.randrange(7))
    options = list("DACBE")[:rng.randrange(2, 6)]
    limits = ["L"+str(j) for j in range(rng.randrange(3))]
    rows = []
    for at in product(*(range(len(a["levels"])) for a in axes)):
        values = {}
        for j, k in enumerate(options):
            cost = rng.randrange(-27, 38)
            values[k] = [cost]+[rng.randrange(-4, 1 if i % 3 == 0 and j == 0 else 2) for _ in limits]
        rows.append(dict(at=list(at), values=values))
    rng.shuffle(rows)
    return dict(kind="grid", probes=prices, max_wait=rng.randrange(12), problem=dict(
        id="comparison"+str(i), unit="credits", regret=rng.randrange(70),
        axes=axes, alternatives=options, limits=limits, rows=rows))


def main(directory):
    verify = runpy.run_path("scripts/verify-choice.py")["verify"]
    sys.path.insert(0, str(Path("connectors/mlflow").resolve()))
    from import_choice import analyze
    rng = Random(271821)
    plans = [study(i, rng) for i in range(192)]
    count, conditions = Counter(), 0
    lines = subprocess.run(["node", "--input-type=module", "-e", BRIDGE], check=True,
                           input=json.dumps(plans).encode(), stdout=subprocess.PIPE, timeout=240).stdout.splitlines()
    for i, (plan, raw) in enumerate(zip(plans, lines, strict=True)):
        expected, packet, metrics = json.loads(raw)
        try:
            decision = verify(packet.encode(), expected, directory)
            summary = analyze(metrics)[0].report
            assert summary["upper"] == decision["worst"] and summary["status"] == decision["status"]
            count[decision["status"]] += 1
            conditions += decision["conditions"]
            if decision["worst"] is None:
                count["infeasible"] += 1
            if decision["fixed"] is None and decision["worst"] is not None:
                count["read_required"] += 1
        except Exception as exc:
            raise RuntimeError("Candidate "+str(i)+" did not match") from exc
    assert all(count[name] for name in ("ready", "hold", "infeasible", "read_required"))
    original = json.loads(packet)
    for change in (dict(extra=True), dict(review=original["review"]+" "), dict(expected="fpol_"+"0"*64),
                   dict(evidence={**original["evidence"],"problem":plans[0]["problem"]})):
        try:
            verify(json.dumps({**original, **change}).encode(), expected, directory)
        except ValueError:
            pass
        else:
            raise AssertionError("Changed evidence accepted")
    print(json.dumps(dict(count, studies=len(plans), conditions=conditions, rejected_edits=4)))


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
