"""Check the public inference example with a separate ungrouped CTMC.

Run from the repo root using Python with NumPy and SciPy. The application
uses uniformization. This oracle uses sparse matrix exponential actions.
Each of the six replicas has its own bit. A crew picks individual members.
The only inputs from TypeScript are the study, choices and answers to check.
"""
import argparse
import json
from pathlib import Path
from subprocess import check_output
import numpy as np
from scipy.sparse import bmat, csr_matrix, eye
from scipy.sparse.linalg import expm_multiply

N = 1024
all_states = np.arange(N)
broken = (all_states[:, None] >> np.arange(10)) & 1
# Router, identity, east power, west power, east A/B/C, west A/B/C
counts = np.column_stack([broken[:, :4], broken[:, 4:7].sum(axis=1),
                          broken[:, 7:].sum(axis=1)])
down = ((counts[:, 0] + counts[:, 1] > 0) |
        ((counts[:, 2].astype(bool) | (counts[:, 4] >= 2)) &
         (counts[:, 3].astype(bool) | (counts[:, 5] >= 2))))
bits = [[0], [1], [2], [3], [4, 5, 6], [7, 8, 9]]
checked, max_error, decisions, decisive = 0, 0., 0, 0

def close(x, y, label):
    global checked, max_error
    delta = np.abs(np.asarray(x, dtype=float) - np.asarray(y, dtype=float))
    error = np.max(delta)
    if not error < 2.e-9:
        raise ValueError((label, error))
    max_error = max(max_error, error)
    checked += delta.size

def generator(spec, order):
    slots = np.full(N, spec['crews'], dtype=int)
    failure, repair = np.zeros((2, N, 6))
    rows, cols, rates = [], [], []
    group = spec['groups']
    priority = [next(i for i, g in enumerate(group) if g['id'] == name) for name in order]
    for i in priority:
        for b in bits[i]:
            d = broken[:, b]
            available = (slots > 0) & (d == 1)
            slots -= available
            up = group[i]['repairPerHour'] * available
            dn = group[i]['failPerHour'] * (1 - d)
            failure[:, i] += dn
            repair[:, i] += up
            move = dn + up
            use = all_states[move > 0]
            rows.extend(use)
            cols.extend(use ^ (1 << b))
            rates.extend(move[use])
            rows.extend(use)
            cols.extend(use)
            rates.extend(-move[use])
    q = csr_matrix((rates, (rows, cols)), shape=(N, N))
    # Expected integrals by appending an absorbing reward coordinate.
    reward = csr_matrix(down.astype(float).reshape(-1, 1))
    step = bmat([[q, reward], [None, csr_matrix((1, 1))]], format='csr')
    # Integrate the state distribution in the lower half of the solution.
    joint = bmat([[q.T, None], [eye(N), csr_matrix((N, N))]], format='csr')
    return q, step, joint, failure, repair

def verify(result):
    global decisions, decisive
    spec = result['spec']
    assert [g['id'] for g in spec['groups']] == ['router', 'identity', 'eastPower', 'westPower', 'east', 'west']
    target = [g['failed'] for g in spec['groups']]
    initial = next(i for i, row in enumerate(counts.tolist()) if row == target)
    rows = {tuple(s): i for i, s in enumerate(result['counts'])}
    assert len(rows) == 256
    position = np.array([rows[tuple(s)] for s in counts])
    close(down, np.array(result['down'])[position], 'root truth table')
    choices = np.array(result['choices'])[:, position]
    dt = spec['hours'] / spec['reviews']
    generators = [generator(spec, s['priority']) for s in spec['policies']]
    v = np.zeros(N)
    evidence = dict(inspection=[], runs=[])
    for t in reversed(range(spec['reviews'])):
        values = np.stack([expm_multiply(step * dt, np.r_[v, 1.])[:N]
                           for _, step, *_ in generators])
        if t == 4:
            evidence['inspection'] = (values[:, np.flatnonzero(position == 28)[0]] * 60).tolist()
        v = values.min(axis=0)
        close(v, values[choices[t], all_states], 'regret')
        close(v, np.array(result['values'][t])[position], 'Bellman recursion')
        unique = np.partition(values, 1, axis=0)[1] - v > 1.e-9
        if not np.array_equal(choices[t][unique], values.argmin(axis=0)[unique]):
            raise ValueError('Different unique choice')
        decisions += N
        decisive += int(unique.sum())
    same = np.flatnonzero(down == down[initial])
    m = len(same)
    killed = []
    for q, *_ in generators:
        block = q[same, :][:, same].T
        killed.append(bmat([[block, None], [eye(m), csr_matrix((m, m))]], format='csr'))
    active = np.minimum(counts.sum(axis=1), spec['crews'])
    waiting = counts.sum(axis=1) - active
    for mode, trace in enumerate(result['outcomes'], -1):
        p = np.zeros(N)
        p[initial] = 1.
        unbroken = p[same]
        repairs, failures = np.zeros((2, 6))
        elapsed = lost = busy = queue = outages = recoveries = 0.
        history = [[0., float(down[initial]), 0., 0.]]
        for t in range(spec['reviews']):
            ts = trace['clock'][t+1]
            rule = choices[t] if mode == -1 else np.full(N, mode)
            fresh = np.zeros_like(p)
            alive = np.zeros_like(unbroken)
            for k, (q, _, joint, f, r) in enumerate(generators):
                select = rule == k
                close(p[select].sum(), ts['rules'][k], 'rule coverage')
                if not np.any(p[select]):
                    continue
                answer = expm_multiply(joint * dt, np.r_[p * select, np.zeros(N)])
                fresh += answer[:N]
                residence = answer[N:]
                failures += residence @ f
                repairs += residence @ r
                busy += residence @ active
                queue += residence @ waiting
                lost += residence @ down
                outages += (residence * (~down)) @ (q @ down.astype(float))
                recoveries += (residence * down) @ (q @ (~down).astype(float))
                obs = expm_multiply(killed[k] * dt, np.r_[unbroken * select[same], np.zeros(m)])
                alive += obs[:m]
                elapsed += obs[m:].sum()
            p, unbroken = fresh, alive
            history.append([float(lost * 60), float(p[down].sum()), float(1 - alive.sum()), float(queue)])
            close([lost * 60, p[down].sum(), 1 - alive.sum(), busy, queue, outages, recoveries],
                  [ts[k] for k in ('minutes', 'down', 'first', 'busy', 'waiting', 'losses', 'restores')],
                  'transient trajectory')
        close(repairs, trace['repairs'], 'completed repairs')
        close(failures, trace['faults'], 'fault arrivals')
        close(elapsed * 60, trace['untilMinutes'], 'restricted first exit time')
        evidence['runs'].append(dict(clock=history, faults=failures.tolist(), repairs=repairs.tolist(),
                                     busy=float(busy), remaining=(p @ counts).tolist()))
    return evidence

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path, help='Store independent results for a display audit.')
    options = parser.parse_args()
    lines = check_output(['node', 'scripts/replay-repairs.mjs']).splitlines()
    reports = [verify(json.loads(line)) for line in lines]
    if options.evidence:
        options.evidence.write_text(json.dumps(reports, allow_nan=False) + '\n', encoding='utf-8')
    print(json.dumps(dict(studies=len(lines), configurations=N, compressed=256, decisions=decisions,
                          unique=decisive, comparisons=checked, maxAbsoluteError=float(max_error)), indent=2))
