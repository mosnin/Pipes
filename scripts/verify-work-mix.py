"""Check work mix endpoints independently with exact fractions and HiGHS.

Run python scripts/verify-work-mix.py from a trusted checkout with Node 22+,
NumPy and SciPy >= 1.12. Only generated counts enter this test.
"""
from fractions import Fraction as F
import json
import math
import random
import subprocess

import numpy as np
from scipy.optimize import linprog


def tasks(seed=481516):
    rng = random.Random(seed)
    def window():
        n = rng.choice([0, 1, rng.randrange(2, 250), rng.randrange(70000, 9999999)])
        yes = rng.randint(0, n)
        return [n, yes, rng.choice([0, rng.randint(0, n-yes)])]
    for i in range(600):
        count = [1, 2, 3, 4, 5, 8, 15, 23, 40, 100][i%10]
        groups = []
        while len(groups) < count:
            a, b = window(), window()
            if (a[0] and b[0]) or (len(groups) and a[0]+b[0]):
                groups.append({"before": a, "after": b})
        options = {"reference": rng.choice(["before", "after", "pooled", "equal", "custom"]),
                   "shiftBP": [0, 1, 9999, 10000, rng.randrange(10001)][i//10%5],
                   "targetBP": rng.randint(-6000, 6000)}
        if options["reference"] == "custom":
            options["weights"] = [rng.randint(0, 2000) for _ in groups]
            options["weights"][0] += 1
        yield [{"format": "fabric1.admissions.v1", "groups": groups}, options]


def rate(row):
    n, d, u = row
    return (F(d,n), F(d+u,n)) if n else (F(0), F(1))


def check(job, result):
    obj, opts = job
    rows = obj["groups"]
    ref = opts["reference"]
    n = len(rows)
    cap = F(opts["shiftBP"], 10000)
    counts = [[g[k][0] for g in rows] for k in ("before", "after")]
    weights = {"custom": opts.get("weights"), "pooled": list(map(sum,zip(*counts))),
               "equal": [1]*n, "before": counts[0], "after": counts[1]}[ref]
    mass = [F(w, sum(weights)) for w in weights]
    rates = [[rate(g[k]) for k in ("before", "after")] for g in rows]
    # Bound each affine statistic independently, over the same unknown rates.
    def affine(kind, side):
        v = F(0)
        for i, rr in enumerate(rates):
            for j in (0,1):
                p = F(counts[j][i], sum(counts[j]))
                factor = {"raw": p, "fixed": mass[i], "composition":p-mass[i]}[kind]
                factor *= -1 if j == 0 else 1
                v += factor*rr[j][side if factor >= 0 else 1-side]
        return v
    def close(x,y):
        assert math.isclose(float(x),float(y),rel_tol=1e-11,abs_tol=2e-13), (x,y)
    for field in ("raw", "fixed", "composition"):
        for side in [0,1]:
            close(affine(field, side),result[field][side])
    # Two independent variables per group, p for the new mass and t
    # for the absolute difference. Minimize over the entire feasible polytope.
    eye = np.eye(n)
    a = np.vstack([np.hstack([eye,-eye]), np.hstack([-eye,-eye]), [0]*n+[1]*n])
    rhs = np.array([*mass,*(-p for p in mass),2*cap], dtype=float)
    errors=[]
    for side, direction in enumerate(("lower","upper")):
        sign = (1,-1)[side]
        c = [b[side]-a[1-side] for a,b in rates]
        witness=result[direction]
        solution=linprog([float(v)*sign for v in c]+[0]*n,A_ub=a,b_ub=rhs,
                         A_eq=[[1]*n+[0]*n],b_eq=[1],bounds=(0.0,1.0),method="highs",
                         options={"dual_feasibility_tolerance":1e-9,
                                  "primal_feasibility_tolerance":1e-9})
        assert solution.success, solution.message
        err=abs(solution.fun*sign-result["bounded"][side])
        assert err<1e-8,err
        errors.append(err)
        implied=list(map(float,mass))
        for u,v,amount in witness["moves"]:
            assert 0<=u<n and 0<=v<n and amount>0
            implied[u]-=amount
            implied[v]+=amount
        close(sum(implied),1)
        assert min(implied)>=-1e-12
        for p,q in zip(implied,witness["shares"],strict=True):
            close(p,q)
        used=sum(abs(float(a)-b)for a,b in zip(mass,implied))/2
        assert used<=float(cap)+1e-12
        close(witness["moved"],used)
        close(result["bounded"][side],sum(float(d)*p for d,p in zip(c,implied)))
        close(result["any"][side],(min,max)[side](c))
        seq=[x[1+side]*sign for x in result["curve"]]
        assert all(a>=b for a,b in zip(seq,seq[1:]))
        close(seq[0]*sign,result["fixed"][side])
        close(seq[-1]*sign,result["any"][side])
    return max(errors)


def main():
    jobs=list(tasks())
    script="""
    import {readFileSync} from "node:fs";
    import {caseMix} from "./integrations/fabric1/work-mix.mjs";
    const jobs=JSON.parse(readFileSync(0,"utf8"));
    console.log(JSON.stringify(jobs.map(([f,o])=>caseMix(f,o))));
    """
    output=subprocess.run(["node","--input-type=module","-e",script],
                          input=json.dumps(jobs),check=True,capture_output=True,text=True)
    checks=[check(j,r) for j,r in zip(jobs,json.loads(output.stdout),strict=True)]
    print(json.dumps({"cases":len(checks),"programs":2*len(checks),
                      "fraction_checks":6*len(checks),"largest_error":max(checks)}))


if __name__=="__main__":
    main()
