"""Check grouped benchmark measurements against independent randomized arithmetic.

Run from the repository root with python3 -B scripts/verify-agreement.py.
Use the MLflow connector environment and --connector to check its validator too.
"""
import argparse
import itertools
import json
import math
from collections import Counter, defaultdict
from random import Random
import statistics
import sys
from subprocess import run

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assignment,benchmarkResult,validateBenchmark}=j("./src/domain/cloud/benchmark");
const {compactAgreement}=j("./src/domain/cloud/agreement");
for(const packet of JSON.parse(readFileSync(0,"utf8"))){
  const {e,f,n,answers,g,t}=packet;
  const {cases,...spec}=validateBenchmark({
    name:"Synthetic",grader:g,repetitions:n,
    version:"bp_"+"a".repeat(32),baseline:"bp_"+"b".repeat(32),output:"grade",baselineOutput:"grade",
    agreement:{minimum:t,reference:"registered"},
    cases:e.map((v,i)=>({input:"Input "+i,expected:"class_"+v,family:"Group "+f[i]}))
  });
  const info={...spec,id:"bench",method:"answer.v1",source:"agent",createdAt:1,
    cases:e.length,trials:e.length*n*2,maxCostMicros:500000};
  const suite={cases,info,rev:0};
  const rows=Array.from({length:info.trials},(_,slot)=>{
    const {index,baseline,repetition}=assignment(info,slot);
    const [a,costMicros,elapsedMs]=answers[Number(baseline)][index][repetition-1];
    return {slot,project:"project"+slot,closed:true,costMicros,elapsedMs,reserved:0,
      state:a===-2?"failed":a===-3?"canceled":"completed",pass:a===e[index],
      ...(g==="label"?{labelId:e.indexOf(a)}:g==="route"?{route:"class_"+a}:{})};
  });
  const value=benchmarkResult(info,rows.reverse(),undefined,suite).agreement;
  process.stdout.write(JSON.stringify([value,Buffer.byteLength(JSON.stringify(compactAgreement(value)))])+"\n");
}
"""


def held(group):
    h = 2166136261
    for byte in ("fabric1.review.v1/group "+str(group)).encode("ascii"):
        h = ((h ^ byte) * 16777619) & 0xffffffff
        h = ((h ^ (h >> 15))*0x2c1b3c6d) & 0xffffffff
        h ^= h >> 12
    return (h >> 31) == 1


def generate(r, serial):
    repeat = r.randint(1, 5)
    size = r.randint(2, 60//repeat)
    groups = r.randint(2, size)
    families = list(range(groups)) + [r.randrange(groups) for _ in range(size-groups)]
    r.shuffle(families)
    nlabels = r.randint(1, min(9, size))
    expected = list(range(nlabels)) + [r.randrange(nlabels) for _ in range(size-nlabels)]
    r.shuffle(expected)
    mode = serial % 9

    def value(side, target):
        if mode == 0:
            return target if side == 0 else -1
        if mode == 1:
            return target
        if mode == 2:
            return -1
        if mode == 3 and r.random() < .15:
            return r.choice((-2, -3))
        if r.random() < (.5 if side else .7):
            return target
        return r.randint(-1, nlabels-1)

    return {"n": repeat, "e": expected, "f": families, "g": r.choice(["text", "label", "route"]),
            "t": r.randint(0, 100), "answers": [
                [[[value(side, target), r.randint(0, 495), r.randint(0, 90000)] for _ in range(repeat)]
                 for target in expected] for side in (0, 1)]}


def equal(x, y):
    assert math.isclose(x, y, rel_tol=1e-11, abs_tol=1e-12), (x, y)


def arm(packet, side, indexes, report):
    raw = packet["answers"][side]
    groups = defaultdict(list)
    runs = []
    correct = Counter()
    for index in indexes:
        for actual, cost, elapsed in raw[index]:
            want = packet["e"][index]
            good = actual == want
            correct[index] += good
            groups[packet["f"][index]].append(good)
            runs.append((want, actual, cost, elapsed))
    assert len(runs) == report["observations"]
    assert sum(correct.values()) == report["correct"]
    equal(report["accuracy"], sum(correct.values())/len(runs))
    assert len(groups) == report["families"]
    equal(report["meanFamilyAccuracy"], statistics.mean(statistics.mean(v) for v in groups.values()))
    assert report["p95Ms"] == sorted(v[3] for v in runs)[math.ceil(len(runs)*.95)-1]
    assert report["costMicros"] == sum(v[2] for v in runs)
    assert report["failures"] == sum(v[1] < -1 for v in runs)
    assert report["unstable"] == sum(0 < n < packet["n"] for n in correct.values())
    if packet["g"] != "text":
        labels = set(v[0] for v in runs)
        reference = Counter(v[0] for v in runs)
        predicted = Counter(v[1] for v in runs)
        hit = Counter(v[0] for v in runs if v[0] == v[1])
        cat = report["categories"]
        assert cat["classes"] == len(labels)
        assert cat["outside"] == predicted[-1]
        equal(cat["balanced"], statistics.mean(hit[k]/reference[k] for k in labels))
        chance = sum(reference[k]*predicted[k] for k in labels)/(len(runs)**2)
        if chance < 1:
            equal(cat["kappa"], (sum(hit.values())/len(runs)-chance)/(1-chance))
        else:
            assert cat["kappa"] is None
    else:
        assert "categories" not in report
    cases = {i: n == packet["n"] for i, n in correct.items()}
    families = {i: all(v) for i, v in groups.items()}
    assert report["reliableCases"] == sum(cases.values()) and report["reliable"] == sum(families.values())
    return cases, families


def verify(packet, report, split):
    indexes = [i for i, f in enumerate(packet["f"]) if split == "all" or held(f) == (split == "holdout")]
    if not indexes:
        assert report is None
        return
    c, g = arm(packet, 0, indexes, report["candidate"])
    b, h = arm(packet, 1, indexes, report["baseline"])
    changes = [int(c[i])-int(b[i]) for i in indexes]
    groups = [packet["f"][i] for i in indexes]
    d = report["sensitivity"]
    if len(g) > 1:
        lo = [statistics.mean(v for k, v in zip(groups, changes) if k != key) for key in set(groups)]
        equal(d["low"], min(lo))
        equal(d["high"], max(lo))
        equal(d["naiveSe"], statistics.stdev(changes)/math.sqrt(len(changes)))
        avg = statistics.mean(changes)
        covariance = sum((a-avg)*(b-avg) for (i, a), (j, b) in itertools.product(enumerate(changes), repeat=2)
                         if groups[i] == groups[j])
        equal(d["se"], math.sqrt(max(0, covariance))/len(changes))
    else:
        assert d is None
    family_changes = [int(g[k])-int(h[k]) for k in g]
    for name, values in (("cases", changes), ("families", family_changes)):
        m = report[name]
        equal(m["change"], statistics.mean(values))
        assert m["gains"] == values.count(1) and m["losses"] == values.count(-1)
    # The exact two-sided test includes all equally or more extreme outcomes.
    count = sum(v != 0 for v in family_changes)
    extreme = abs(sum(family_changes))
    equal(report["families"]["p"], sum(math.comb(count, k) for k in range(count+1)
          if abs(count-2*k) >= extreme)/2**count)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--studies", type=int, default=512)
    parser.add_argument("--seed", type=int, default=118)
    parser.add_argument("--connector", action="store_true")
    args = parser.parse_args()
    if args.connector:
        sys.path.insert(0, "connectors/mlflow")
        from import_agreement import validate
    rng = Random(args.seed)
    totals = Counter()
    decisions = Counter()
    assert 1 <= args.studies <= 50000
    for start in range(0, args.studies, 1024):
        batch = [generate(rng, i) for i in range(start, min(start+1024, args.studies))]
        result = run(["node", "--input-type=module", "-e", RUN], input=json.dumps(batch),
                     check=True, text=True, stdout=-1, timeout=180)
        for packet, line in zip(batch, result.stdout.splitlines(), strict=True):
            output, size = json.loads(line)
            for split in ("all", "development", "holdout"):
                verify(packet, output[split], split)
            if args.connector:
                assert validate(output) == packet["n"]
            totals["studies"] += 1
            totals["projects"] += len(packet["f"])*packet["n"]*2
            totals["max_bytes"] = max(totals["max_bytes"], size)
            decisions[output["reason"]] += 1
    assert totals["max_bytes"] < 400
    print(json.dumps({"totals": totals, "decisions": decisions, "connector": args.connector}))


if __name__ == "__main__":
    main()
