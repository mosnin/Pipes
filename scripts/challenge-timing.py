"""Check timing games by enumerating maps and masking unseen histories."""
from collections import Counter
from functools import lru_cache
from itertools import product
import json
import sys


@lru_cache(maxsize=100)
def maps(a, d, game, player):
    # Construct all tables, even tables that would use future information.
    # Discard an answer if two indistinguishable inputs choose different moves.
    plans, worlds = [list(product(*(range(w) for w in seq))) for seq in (a, d)]
    source, target = (worlds, plans) if player else (plans, worlds)
    def legal(table):
        if (game == "fixed" and player) or (game == "hindsight" and not player):
            return len(set(table)) == 1
        if game == "responsive":
            for i,x in enumerate(source):
                for j,y in enumerate(source[:i]):
                    k = next(k for k,(l,r) in enumerate(zip(x,y)) if l != r)
                    cutoff = k + int(player)
                    if target[table[i]][:cutoff] != target[table[j]][:cutoff]:
                        return False
        return True
    return [f for f in product(range(len(target)), repeat=len(source)) if legal(f)]


def audit(q, tally):
    a, d = [tuple(q['shape'][key]) for key in ('starts','times')]
    p, w = [len(list(product(*(range(n) for n in seq)))) for seq in (a,d)]
    leaves = q['data']
    sign = 1 if q['direction'] == 'minimum' else -1
    for game, result in q['games'].items():
        policies = maps(a,d,game,True)
        guaranteed, optimistic = {}, {}
        for f in policies:
            trace = [leaves[plan*w+world] for world,plan in enumerate(f)]
            if any(row['state']=='fail' for row in trace):
                continue
            end = max(row['finish'] for row in trace)
            optimistic[f] = end
            if all(row['state']=='pass' for row in trace):
                guaranteed[f] = (end,-min(sign*row['score'] for row in trace))
        answer = "pass" if guaranteed else "open" if optimistic else "fail"
        assert result['state'] == answer
        assert result.get('possible') == min(optimistic.values(),default=None)
        if optimistic:
            f = tuple(result['plans'])
            assert f in optimistic
            if guaranteed:
                best = min(guaranteed.values())
                assert guaranteed[f] == best
                assert result['finish'] == best[0] and result['score'] == -sign*best[1]
                witness = result['witness']
                assert f[witness%w] == witness//w and leaves[witness]['score'] == result['score']
            else:
                assert optimistic[f] == result['possible']
        else:
            assert 'plans' not in result
        if not guaranteed:
            counter = tuple(result['counter'])
            assert counter in maps(a,d,game,False)
            for plan,world in enumerate(counter):
                state = leaves[plan*w+world]['state']
                assert state != "pass" and (optimistic or state=="fail")
            tally['counterentries'] += p
        else:
            assert 'counter' not in result
        tally['tables'] += len(policies)
        tally[answer] += 1
    f,r,h = (q['games'][g]['state'] for g in ['fixed','responsive','hindsight'])
    tally['responsive_only'] += int(f == 'fail' and r == 'pass')
    tally['hindsight_only'] += int(r == 'fail' and h == 'pass')
    tally['matrices'] += 1


if __name__ == '__main__':
    stats=Counter()
    for line in sys.stdin:
        audit(json.loads(line),stats)
    assert stats['matrices']==3*3**8+3*256+3
    assert min(stats['responsive_only'],stats['hindsight_only'])>0
    print(json.dumps(stats,sort_keys=True))
