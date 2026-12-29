"""Challenge signed load histories against continuous closed forms.

Run python3 -B scripts/verify-histories.py from this checkout with mpmath.
The independent oracle integrates each rotated impulse analytically, splitting
at the actual zeros. It also maximizes over times and constant input signs,
and evolves the applied input forward in the physical coordinates. This is a
high precision regression test. It is not a formal proof of the solver.
"""
import argparse
from collections import Counter
from fractions import Fraction as F
from itertools import product
from random import Random
from subprocess import Popen, PIPE
import json
import mpmath as mp

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {decimal}=j("./src/domain/studio/invariance/fraction");
const {intervalKernel,real}=j("./src/domain/studio/reach/interval");
const {sum,powers,distance}=j("./src/domain/studio/reach/bounds");
const {compress,replay}=j("./src/domain/studio/reach/replay");
for(const [id,c] of JSON.parse(readFileSync(0,"utf8")).entries()){
  const {d,w,u,v,b,limits,refine,count,target}=c;
  const k=intervalKernel([[-d,-w*u],[w*v,-d]].map(row=>row.map(decimal)),refine);
  const p=powers(k,count),rate=b.map(decimal);
  const res=sum(k,p,count,rate,limits.map(decimal),target);
  const states=res.states.map(s=>({
    lo:distance(k,s.lower),hi:distance(k,s.upper),fixed:distance(k,s.fixed),
    fixedHi:distance(k,s.constant),atEnd:distance(k,s.atEnd),first:s.first,possible:s.possible}));
  const run=t=>replay(k,p,rate,compress(res.history,t),t,target);
  const first=states[target].first;
  console.log(JSON.stringify({id,h:k.step,states,tail:res.tail?.map(x=>distance(k,x)),
    q:real(res.q),peak:run(count),crossing:first?run(first):undefined,samples:res.samples}));
}
"""


def generate(n):
    rng = Random(674111)
    for i in range(n):
        u = 2 ** rng.randint(-2, 2)
        yield dict(d=rng.randint(1, 24)/8, w=rng.choice([-1, 1])*rng.randint(1, 42)/8,
                   u=u, v=1/u, b=[rng.randint(0, 16)/8, rng.randint(0, 16)/8],
                   limits=[rng.randint(0, 24)/16 for _ in range(2)],
                   count=rng.choice([64, 128, 256, 512, 1024]), target=i % 2, refine=i % 4)


def num(t):
    f = F(t)
    return mp.mpf(f.numerator)/f.denominator


def close(x, y):
    return abs(x-y) < mp.mpf('1e-55') * (1+abs(x)+abs(y))


def le(x, y):
    assert x <= y or close(x, y), (x, y)


def check(c, out, stats):
    d, w, u, v = map(num, (c['d'], c['w'], c['u'], c['v']))
    b = list(map(num, c['b']))
    h, n, target = num(out['h']), c['count'], c['target']
    period = mp.pi/abs(w)
    factor = mp.exp(-period*d)
    angle = mp.mpc(-d, w)
    horizon = n*h
    axes = [[1, u*1j], [-v*1j, 1]]

    # exp(At)_ij is the real part of axes[i][j] exp((-d+iw)t).
    cache = {0: mp.mpc(1), mp.inf: mp.mpc(0)}

    def e(t):
        if t not in cache:
            cache[t] = mp.exp(angle*t)
        return cache[t]

    def value(a, t):
        return mp.re(a * (e(t)-1) / angle)

    def varying(a, t):
        # Zeros are half a turn apart after the first. The absolute area
        # between successive zeros shrinks by exp(-pi*d/abs(w)).
        first = period/2 if not mp.im(a) else period
        if t <= first:
            return abs(value(a, t))
        total = abs(value(a, first))
        area = abs(value(a, first+period)-value(a, first))
        if t == mp.inf:
            return total + area/(1-factor)
        full = int((t-first)/period)
        return (total + area*(1-factor**full)/(1-factor)
                + abs(value(a, t)-value(a, first+full*period)))

    def variable(i, t):
        return sum(b[j]*varying(a, t) for j, a in enumerate(axes[i]))

    def extrema(i):
        # For a fixed signed input, extrema follow alternating damped lobes.
        # The first two extrema and both endpoints suffice for any horizon.
        for signs in product([-1, 1], repeat=2):
            a = sum(signs[j]*b[j]*a for j, a in enumerate(axes[i]))
            root = ((mp.pi/2-mp.arg(a))/w) % period
            yield a, [(t, value(a, t)) for t in (root, root+period)]

    fixed = [list(extrema(i)) for i in range(2)]

    def constant(i, t):
        return max(max([mp.mpf(0), value(a, t)] + [z for u, z in knots if u <= t])
                   for a, knots in fixed[i])

    for s in out['samples']:
        t = s['tick']*h
        x, y = variable(target, t), constant(target, t)
        le(num(s['lo']), x)
        le(x, num(s['high']))
        le(num(s['steady']), y)
        le(y, num(s['ceiling']))
        stats['sample_bounds'] += 4
    for i, s in enumerate(out['states']):
        limit = num(c['limits'][i])
        t = (s['possible']-1 if s['possible'] else n)*h
        le(variable(i, t), limit)
        if s['first']:
            assert variable(i, s['first']*h) > limit
            stats['hits'] += 1
        le(num(s['lo']), variable(i, horizon))
        le(variable(i, horizon), num(s['hi']))
        le(num(s['fixed']), constant(i, horizon))
        le(constant(i, horizon), num(s['fixedHi']))
        if 'tail' in out:
            extra = num(out['tail'][i])
            le(variable(i, mp.inf) - variable(i, horizon), extra)
            le(variable(i, mp.inf), num(s['hi'])+extra)
            le(constant(i, mp.inf), max(num(s['fixedHi']), num(s['atEnd'])+extra))
            stats['tails'] += 1
        else:
            stats['finite'] += 1

    for key in ['peak', 'crossing']:
        if key not in out:
            continue
        path = out[key]
        # Treat x+i*u*y as a single complex velocity. Evolve it from
        # tick zero, using exact integrals at every sample and switch.
        z, tick = mp.mpc(0), 0
        events = {s['tick']: s for s in path['path']}
        for row in path['steps']:
            assert row['begin'] == tick < row['end']
            rates = [b[j]*{'+':1, '-':-1, '0':0}[s] for j, s in enumerate(row['signs'])]
            force = rates[0] + mp.j*u*rates[1]
            for k in sorted({k for k in events if tick < k <= row['end']} | {row['end']}):
                gain = e((k-tick)*h)
                z = gain*z + (gain-1)*force/angle
                tick = k
                if k in events:
                    actual = [z.real, z.imag/u][target]
                    le(num(events[k]['low']), actual)
                    le(actual, num(events[k]['high']))
                    stats['samples'] += 1
            stats['segments'] += 1
        assert path['stop'] == tick and num(path['at']) == tick*h
        for i, a in enumerate((z.real, z.imag/u)):
            le(num(path['final'][i]['low']), a)
            le(a, num(path['final'][i]['high']))
        if key == 'crossing':
            assert num(path['final'][target]['low']) > num(c['limits'][target])
            stats['crossings'] += 1
        else:
            le(num(out['states'][target]['lo']), [z.real, z.imag/u][target])
    stats['cases'] += 1


def main():
    arg = argparse.ArgumentParser()
    arg.add_argument('--cases', default=128, type=int)
    args = arg.parse_args()
    if args.cases < 1 or not __debug__:
        raise SystemExit('Supply a positive case count and leave assertions enabled')
    mp.mp.dps = 85
    stats = Counter()
    cases = list(generate(args.cases))
    with Popen(['node', '--input-type=module', '-e', RUN], stdin=PIPE, stdout=PIPE, text=True) as p:
        p.stdin.write(json.dumps(cases))
        p.stdin.close()
        try:
            for i, line in enumerate(p.stdout):
                result = json.loads(line)
                assert result['id'] == i
                check(cases[i], result, stats)
                if (i+1)%256 == 0:
                    print(i+1, 'cases verified', flush=True)
            assert p.wait() == 0 and stats['cases'] == len(cases)
        except Exception:
            if 'i' in locals():
                print('Case', i, cases[i], flush=True)
            p.terminate()
            raise
    print(json.dumps(stats, sort_keys=True))


if __name__ == '__main__':
    main()
