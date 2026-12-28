"""Independent checks for the example. Uses ten labelled components and
direct competing exponential clocks. No uniformization or downtime grid.
"""
from collections.abc import Sequence
import json
from pathlib import Path
import runpy
from subprocess import check_output
import numpy as np

oracle = runpy.run_path("scripts/verify-repairs.py")
down = oracle["down"]
groups = oracle["bits"]
counts = oracle["counts"]


def races(spec):
    edges, rates = [], []
    for rule in spec["policies"]:
        q = oracle["generator"](spec, rule["priority"])[0]
        q.setdiag(0)
        q.eliminate_zeros()
        choices = np.zeros((len(down), len(groups) + 4), dtype=np.int32)
        sums = np.zeros_like(choices, dtype=float)
        for s in range(len(down)):
            row = slice(q.indptr[s], q.indptr[s+1])
            n = row.stop-row.start
            choices[s, :n] = q.indices[row]
            sums[s, :n] = q.data[row]
        edges.append(choices)
        rates.append(sums.cumsum(axis=1))
    return np.asarray(edges), np.asarray(rates)


def simulate(answer, samples, seed, fixed=-1):
    spec = answer["spec"]
    choices = np.asarray(answer["choices"], dtype=int)
    compressed = {tuple(v): i for i, v in enumerate(answer["counts"])}
    count_id = np.asarray([compressed[tuple(row)] for row in counts])
    initial = sum(1 << b for group, bits in zip(spec["groups"], groups)
                  for b in bits[:group["failed"]])
    edges, rates = races(spec)
    rng = np.random.default_rng(seed)
    interval = spec["hours"] * 60.0 / spec["reviews"]
    totals = np.zeros(samples)
    jumps = 0
    for start in range(0, samples, 32768):
        loss = totals[start:start + 32768]
        state = np.full(len(loss), initial, dtype=np.int32)
        for policy in choices:
            ranking = policy[count_id[state]] if fixed < 0 else np.full_like(state, fixed)
            left = np.full(len(loss), interval)
            active = np.arange(len(loss))
            while len(active):
                s = state[active]
                a = ranking[active]
                total = rates[a, s, -1]
                clock = np.full(len(active), np.inf)
                np.divide(60 * rng.standard_exponential(len(active)), total, out=clock, where=total>0)
                loss[active] += down[s] * np.minimum(left[active], clock)
                left[active] -= clock
                active = active[left[active]>0]
                if len(active):
                    s,a = state[active],ranking[active]
                    boundaries = rates[a,s]
                    pick = rng.random(len(active)) * boundaries[:, -1]
                    event = (boundaries <= pick[:,None]).sum(axis=1)
                    state[active] = edges[a,s,event]
                    jumps += len(active)
    return totals, jumps


def describe(loss, thresholds: Sequence[float]):
    return dict(mean=float(loss.mean()), sd=float(loss.std()), percentiles=[
        float(v) for v in np.quantile(loss,[.5,.75,.9,.95,.99])],
        exceed=[float(np.mean(loss > m)) for m in thresholds],
        excess=[float(np.mean(np.maximum(loss-m,0))) for m in thresholds])


if __name__ == "__main__":
    import argparse
    cli = argparse.ArgumentParser()
    cli.add_argument("--samples",type=int,default=262144)
    cli.add_argument("--sets",nargs="+",type=int,default=[0,5,1,7])
    args = cli.parse_args()
    cases = check_output(["node","scripts/replay-repairs.mjs"]).splitlines()
    for i in args.sets:
        answer = json.loads(cases[i])
        steps = [0,5,15,30,35,45,60,90,120,180,240,360]
        y, events = simulate(answer, args.samples, 857415+i)
        print(json.dumps(dict(case=i,samples=len(y),events=events,thresholds=steps,
                              **describe(y,steps))),flush=True)
