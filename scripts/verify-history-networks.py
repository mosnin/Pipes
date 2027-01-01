"""Cross-check the load solver on coupled, singular and disconnected networks.

Use python3 -B scripts/verify-history-networks.py --cases 256. Requires mpmath.
This is independent finite testing, not interval certification. Samples of
the unknown within-cell integral can falsify an upper bound but cannot prove it.
"""
import argparse
import json
from collections import Counter
from fractions import Fraction as F
from random import Random
from subprocess import PIPE, Popen
from decimal import Decimal as D, getcontext
import mpmath as mp

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
import {once} from "node:events";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {decimal}=j("./src/domain/studio/invariance/fraction");
const {intervalKernel,real}=j("./src/domain/studio/reach/interval");
const {sum,powers,distance}=j("./src/domain/studio/reach/bounds");
const {compress,replay}=j("./src/domain/studio/reach/replay");
for(const [id,{A,b,refine,n,i}] of JSON.parse(readFileSync(0,"utf8")).entries()){
  const k=intervalKernel(A.map(row=>row.map(decimal)),refine), t=powers(k,n);
  const r=b.map(decimal),p=sum(k,t,n,r,b.map(()=>undefined),i);
  const path=replay(k,t,r,compress(p.history,n),n,i);
  const states=p.states.map(s=>[s.lower,s.upper,s.fixed,s.constant,s.atEnd].map(x=>distance(k,x)));
  const data={id,h:k.step,q:real(p.q),states,path,tail:p.tail?.map(x=>distance(k,x))};
  if(!process.stdout.write(JSON.stringify(data)+"\n"))await once(process.stdout,"drain");
}
"""


def generate(count):
    rng = Random(31947)
    for k in range(count):
        size = (k % 6) + 1
        kind = (k // 6) % 5
        # Include dense, triangular, nilpotent, separated and growing blocks.
        a = [[rng.randint(-6, 6)/8 if rng.random() < .75 else 0
              for j in range(size)] for i in range(size)]
        for i in range(size):
            a[i][i] = -rng.randint(2, 20)/8
            if kind in (1, 2):
                for j in range(i):
                    a[i][j] = 0
            if kind == 2 and size > 1:
                a[i][i] = 0
                if i:
                    a[i-1][i] = 1
            if kind == 3:
                for j in range(size):
                    if i % 2 != j % 2:
                        a[i][j] = 0
            if kind == 4 and i == 0:
                a[i][i] = .5
        b = [rng.randint(0, 12)/8 for i in range(size)]
        if kind == 3:
            b[1::2] = [0]*len(b[1::2])
        yield dict(A=a, b=b, n=64 << rng.randrange(3), refine=rng.randrange(4), i=rng.randrange(size))


def dec(x):
    v = F(x)
    return D(v.numerator)/D(v.denominator)


def le(x, y):
    assert x-y < D('1e-54') * (1+abs(x)+abs(y)), (x, y)


def multiply(a, b):
    bt = list(zip(*b))
    return [[sum(v*w for v, w in zip(row, col)) for col in bt] for row in a]


def check(c, r, stats):
    n, a, b, index = c['n'], c['A'], list(map(dec, c['b'])), c['i']
    size, h = len(a), F(r['h'])
    # Exponentiate an augmented system directly at a quarter time step.
    # The top-right block is the exact integral for constant forcing.
    aug = mp.zeros(2*size)
    for i in range(size):
        for j in range(size):
            aug[i, j] = a[i][j]
        aug[i, i+size] = 1
    exp = mp.expm(aug*h.numerator/(h.denominator*4))
    e, f = [[[D(str(exp[i, j+offset])) for j in range(size)]
              for i in range(size)] for offset in (0, size)]
    whole = [[D(int(i == j)) for j in range(size)] for i in range(size)]
    zero = [[D(0)]*size for _ in range(size)]
    partial, total = zero, zero
    fixed = [D(0)]*size
    sampled, coarse, grid = fixed[:], fixed[:], fixed[:]
    count = 4*n + (4*n if 'tail' in r else 0)
    deltas = []
    for t in range(1, count+1):
        delta = multiply(whole, f)
        whole = multiply(whole, e)
        for i in range(size):
            sampled[i] += sum(abs(v)*w for v, w in zip(delta[i], b))
        if t > 4*n:
            continue
        partial = [[v+w for v, w in zip(x, y)] for x, y in zip(partial, delta)]
        total = [[v+w for v, w in zip(x, y)] for x, y in zip(total, delta)]
        for i in range(size):
            peak = sum(abs(v)*w for v, w in zip(total[i], b))
            fixed[i] = max(fixed[i], peak)
            if t % 4 == 0:
                grid[i] = max(grid[i], peak)
                coarse[i] += sum(abs(v)*w for v, w in zip(partial[i], b))
        if t % 4 == 0:
            deltas.append(partial)
            partial = zero
        if t == 4*n:
            le(max(sum(map(abs, row)) for row in whole), dec(r['q']))
            horizon = sampled[:]
    stats['quarter_steps'] += count
    path = r['path']
    actual = [D(0)]*size
    cursor = 0
    for segment in path['steps']:
        assert cursor == segment['begin'] < segment['end']
        rates = [w*{'0':0, '-':-1, '+':1}[v] for v, w in zip(segment['signs'], b)]
        while cursor < segment['end']:
            contribution = deltas[n-1-cursor]
            for i in range(size):
                actual[i] += sum(v*w for v, w in zip(contribution[i], rates))
            cursor += 1
    assert cursor == n
    for i, state in enumerate(r['states']):
        lo, upper, held, cap, end = map(dec, state)
        le(lo, coarse[i])
        le(coarse[i], horizon[i])
        le(horizon[i], upper)
        le(held, grid[i])
        le(fixed[i], cap)
        le(sum(abs(v)*w for v, w in zip(total[i], b)), end)
        le(dec(path['final'][i]['low']), actual[i])
        le(actual[i], dec(path['final'][i]['high']))
        if i == index:
            le(lo, actual[i])
        if 'tail' in r:
            le(sampled[i]-horizon[i], dec(r['tail'][i]))
            stats['tails'] += 1
        if upper == 0:
            stats['zero'] += 1
        stats['rows'] += 1
    stats['cases'] += 1


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cases', type=int, default=64)
    args = parser.parse_args()
    if args.cases < 1 or not __debug__:
        raise SystemExit('Use positive case count and leave assertions enabled')
    mp.mp.dps = 100
    getcontext().prec = 85
    counts = Counter()
    cases = list(generate(args.cases))
    with Popen(['node', '--input-type=module', '-e', RUN], stdin=PIPE, stdout=PIPE, text=True) as p:
        p.stdin.write(json.dumps(cases))
        p.stdin.close()
        try:
            for i, raw in enumerate(p.stdout):
                r = json.loads(raw)
                assert r['id'] == i
                check(cases[i], r, counts)
                if (i+1)%64 == 0:
                    print(i+1, 'cases verified', flush=True)
            assert p.wait() == 0 and counts['cases'] == len(cases)
        except Exception:
            if 'i' in locals():
                print('Case', i, cases[i], flush=True)
            p.terminate()
            raise
    print(json.dumps(counts, sort_keys=True))


if __name__ == '__main__':
    main()
