"""Check feedback and transient certificates outside the product.

Run python3 -B scripts/verify-feedback.py from the checkout with mpmath.
Exact rational substitution covers both inverses, failure directions, scale,
returns, constant-rate witnesses and the entire proposed change. High precision
matrix exponentials challenge the independently rounded Poisson series. Those
numeric comparisons are regression evidence, not a solver proof.
"""
import argparse
from collections import Counter
from fractions import Fraction as F
from random import Random
from subprocess import Popen, PIPE
import json
import mpmath as mp

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {decimal,one}=j("./src/domain/studio/invariance/fraction");
const {resolve}=j("./src/domain/studio/propagation/matrix");
const {envelopes,witness}=j("./src/domain/studio/propagation/limits");
const {transient}=j("./src/domain/studio/propagation/clock");
const {derive}=j("./src/domain/studio/propagation/tune");
const cases=JSON.parse(readFileSync(0,"utf8"));
for(const [i,{matrix,rates,limits,duration,delta,row}] of cases.entries()){
  const a=matrix.map(v=>v.map(decimal)),r=resolve(a);
  if(r.kind==="obstruction"){console.log(JSON.stringify({i,r}));continue;}
  const b=rates.map(decimal);
  const env=envelopes(a,r,b,limits.map(x=>x===null?undefined:decimal(x)));
  const clock=transient(a,r,env,decimal(duration));
  const witnesses=a.map((_,k)=>witness(r,b,k));
  const plan=derive(r.g,env,row,delta.map(decimal));
  const change=plan.step?{step:plan.step,at:plan.at(plan.step),binding:plan.binding}:undefined;
  console.log(JSON.stringify({i,r,env,clock,witnesses,end:plan.end,change}));
}
"""


def generate(count):
    rng = Random(15421)
    for k in range(count):
        n = 1 + (k // 2) % 7
        kind = (k // 7 + k) % 9
        signs = rng.choices([-1, 1], k=n)
        m = []
        for i in range(n):
            line = []
            for j in range(n):
                sign = (1 if kind == 0 else signs[i]*signs[j] if kind <= 2
                        else rng.choice([-1, 1]))
                x = sign * rng.randrange(5)
                line.append(0 if i == j or (kind == 4 and j < i) or rng.random() < .36 else x)
            line[i] = -(rng.randrange(1, 5) + sum(map(abs, line)))
            if kind == 4:
                line[i] = -1
            m.append(line)
        if kind in (7, 8):
            # Closed neutral/expanding ring on a known subset of the vertices.
            # On half the examples the edge signs prevent a global orientation.
            group = rng.sample(range(n), rng.randrange(1, n+1))
            if len(group) == 1:
                i = group[0]
                m[i][i] = kind-7
            else:
                for pos, i in enumerate(group):
                    j = group[pos-1]
                    m[i][i] = -1
                    m[i][j] = (kind-6) * (-1 if k % 2 and pos == 0 else 1)
            if k % 2 == 0:
                m = [[abs(x) if i != j else x for j, x in enumerate(line)] for i, line in enumerate(m)]
        b = [rng.randrange(0, 7) for _ in range(n)]
        limits = [None if rng.random() < 0.15 else rng.choice([0, .125, .25, .5, 1, 1.5, 2, 4, 8, 16])
                  for _ in range(n)]
        row = rng.randrange(n)
        delta = [rng.randrange(5) if row == j else rng.randrange(1+abs(v)) for j, v in enumerate(m[row])]
        yield dict(matrix=m, rates=b, limits=limits, duration=rng.randrange(1, 30), row=row,
                   delta=delta, fail=kind >= 7)


def dec(s):
    x = F(s)
    return mp.mpf(x.numerator)/x.denominator


def vector(row):
    return list(map(F, row))


def dot(row, x):
    return sum(a*b for a, b in zip(row, x, strict=True))


def times(m, x):
    return [dot(row, x) for row in m]


def orientable(a):
    # All binary signatures are small enough to enumerate independently.
    for mask in range(1 << (len(a)-1)):
        if all((v >= 0 if ((mask >> j) ^ (mask >> i)) & 1 == 0 else v <= 0)
               for i, row in enumerate(a) for j, v in enumerate(row) if i != j):
            return True
    return False


def check_inverse(m, g, counts):
    for j, col in enumerate(zip(*g, strict=True)):
        assert times(m, col) == [-int(i == j) for i in range(len(g))]
        counts["identity_entries"] += len(g)


def check_change(c, u, m, h, limits, counts):
    b = c["rates"]
    index, delta = c["row"], c["delta"]
    def check(step, y):
        assert 0 <= step <= 1 and all(0 <= k <= v for k, v in zip(y, h, strict=True))
        actual = times(m, y)
        actual[index] -= step * dot(delta, y)
        assert actual == [-v for v in b]
    end = vector(u["end"])
    check(F(1), end)
    ok = all(x is None or v <= x for v, x in zip(end, limits, strict=True))
    assert ok == ("change" in u)
    counts["endpoints"] += 1
    if ok:
        z = u["change"]
        step = F(z["step"])
        v = vector(z["at"])
        check(step, v)
        assert all(x is None or a <= x for a, x in zip(v, limits, strict=True))
        tied = [i for i, x in enumerate(limits) if x is not None and h[i] > x == v[i]]
        assert tied == z["binding"] and bool(step) == bool(tied)
        if tied:
            # Strict improvement from the old level to the tight one, plus
            # the monotone fractional response, establishes minimality.
            assert all(v[i] < h[i] and end[i] <= v[i] for i in tied)
            counts["tight_changes"] += 1

def check_clock(c, u, m, h, limits, counts):
    clock = u.get("clock")
    active = [i for i, v in enumerate(h) if v and limits[i] is not None]
    assert bool(clock) == bool(active)
    if not active:
        return
    assert clock["active"] == active
    t = mp.matrix(m)
    r = mp.matrix(list(map(dec, h)))
    tol = mp.mpf("1e-68")
    grid = list(map(lambda item: F(item["at"]), clock["samples"]))
    assert len(grid) == 33 and grid[0] == 0
    remain, last, advances = r, F(0), {}
    for k, item in enumerate(clock["samples"]):
        dt = grid[k]-last
        assert dt >= 0
        if dt:
            if dt not in advances:
                advances[dt] = mp.expm(t*dec(dt))
            remain = advances[dt]*remain
        last = grid[k]
        for i, pair in zip(active, item["values"], strict=True):
            v = (r[i]-remain[i])/r[i]
            lo, hi = vector(pair)
            assert 0 <= lo <= hi <= 1
            assert dec(lo)-tol <= v <= dec(hi)+tol, (i, pair, str(v))
            counts["transient_intervals"] += 1
    if "safeUntil" in clock:
        safe = F(clock["safeUntil"])
        verify = r-mp.expm(t*dec(safe))*r
        assert all(verify[i] <= dec(limits[i])+tol for i in active)
        counts["safe_times"] += 1
    if "hit" in clock:
        by, i = F(clock["hit"]["by"]), clock["hit"]["index"]
        assert by > F(clock["safeUntil"]) and i in active
        # Use the true signed system and the witness chosen for this target.
        a = mp.matrix(c["matrix"])
        steady = mp.matrix(list(map(dec, u["witnesses"][i]["steady"])))
        actual = steady-mp.expm(a*dec(by))*steady
        assert actual[i] > dec(limits[i]), (i, actual[i], limits[i])
        counts["witness_"+clock["hit"]["method"]] += 1
    counts["clocks"] += 1

def verify(c, u, counts):
    r, a = u["r"], c["matrix"]
    size = len(a)
    m = [[x if i == j else abs(x) for j, x in enumerate(row)] for i, row in enumerate(a)]
    signs = r.get("signs")
    assert bool(signs) == orientable(a)
    if signs:
        assert all(x in (-1, 1) for x in signs)
        assert all(signs[i]*signs[j]*v == m[i][j] for i, row in enumerate(a) for j, v in enumerate(row))
    if c["fail"]:
        assert r["kind"] == "obstruction"
        v, rate = vector(r["state"]), vector(r["rate"])
        assert max(v) > 0 and min(v) >= 0 and min(rate) >= 0 and times(m, v) == rate
        counts["nondecaying" if signs else "unproved"] += 1
        return
    assert r["kind"] == "inverse"
    env = u["env"]
    b = c["rates"]
    limits = [F(x) if x is not None else None for x in c["limits"]]
    g, signed = list(map(vector, r["g"])), list(map(vector, r["signed"]))
    check_inverse(m, g, counts)
    check_inverse(a, signed, counts)
    w = vector(r["scale"])
    assert min(w) > 0 and times(m, w) == [-1]*size and F(r["decay"]) == 1/max(w)
    h = times(g, b)
    assert vector(env["bound"]) == h and times(m, h) == [-x for x in b]
    low = []
    for i, state in enumerate(env["states"]):
        assert all(abs(x) <= y for x, y in zip(signed[i], g[i], strict=True))
        assert F(state["returned"]) == 1 - 1/(-m[i][i]*g[i][i])
        assert (1-F(state["returned"]))*F(state["multiplier"]) == 1
        witness = u["witnesses"][i]
        f, y = vector(witness["forcing"]), vector(witness["steady"])
        assert all(abs(x) <= v for x, v in zip(f, b, strict=True))
        assert times(a, y) == [-v for v in f]
        assert y[i] == dot(list(map(abs, signed[i])), b) == F(state["floor"])
        assert 0 <= y[i] <= h[i]
        if signs:
            assert y[i] == h[i]
        low.append(y[i])
        limit = limits[i]
        expected = ("unrated" if limit is None else "within" if h[i] <= limit
                    else "breach" if y[i] > limit else "open")
        assert state["status"] == expected
        counts["state_"+expected] += 1
    for prop, values in (("upper", h), ("lower", low)):
        z = env[prop]
        ratios = {i:x/values[i] for i, x in enumerate(limits) if x is not None and values[i]}
        if ratios:
            assert min(ratios.values()) == F(z["multiple"])
            assert z["tied"] == [i for i, s in ratios.items() if s == F(z["multiple"])]
        else:
            assert not z["tied"] and "multiple" not in z
    check_change(c, u, m, h, limits, counts)
    check_clock(c, u, m, h, limits, counts)
    counts["contracting"] += 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", type=int, default=512)
    cases = list(generate(parser.parse_args().cases))
    if not __debug__ or not cases:
        raise SystemExit('Use positive case count and leave assertions enabled')
    counts = Counter()
    mp.mp.dps = 94
    with Popen(["node", "--input-type=module", "-e", RUN], stdin=PIPE, stdout=PIPE, text=True) as p:
        p.stdin.write(json.dumps(cases))
        p.stdin.close()
        for line in p.stdout:
            out = json.loads(line)
            i = counts["cases"]
            assert out["i"] == i
            try:
                verify(cases[i], out, counts)
            except Exception:
                print("Failed case", i, cases[i], flush=True)
                p.kill()
                raise
            counts["cases"] += 1
        assert p.wait() == 0 and counts["cases"] == len(cases)
    print(json.dumps(dict(counts), sort_keys=True))
