"""Independent cross-check using 2-bit state sets and a finite greatest fixed point.

    node scripts/sample-interfaces.mjs | python3 scripts/challenge-interfaces.py
"""
import sys

# Each event target encodes zero for absent or a bit for the state.
def automaton(n):
    edges = [(n // 3**k) % 3 for k in range(6)]
    steps = (edges[:3], edges[3:])
    def close(mask):
        # One step is sufficient with only two distinct states.
        return mask | (steps[0][2] if mask & 1 else 0) | (steps[1][2] if mask & 2 else 0)
    def observe(mask):
        states = [s for s in (0,1) if (1<<s) & mask]
        quiet = 0
        blocked = cycle = False
        possible = [0,0]
        required = [True,True]
        for state in states:
            incoming, outgoing, hidden = steps[state]
            if incoming and not (outgoing or hidden):
                quiet |= 1 << state
            if not (incoming or outgoing or hidden):
                blocked = True
            # Three consecutive hidden steps imply a repeated state.
            cursor = state
            for _ in range(3):
                dest = steps[cursor][2]
                if not dest:
                    break
                cursor = dest-1
            else:
                cycle = True
            for i in range(2):
                possible[i] |= steps[state][i]
                required[i] &= bool(steps[state][i])
        ends = (1 if blocked else 0) | (2 if cycle else 0)
        return (*required,ends,close(possible[0]),close(possible[1]),quiet)
    return close(1), {m:observe(m) for m in (1,2,3) if close(m)==m}

def expected(left, right):
    # Compare all closed pairs at once, even those unreachable from the start.
    # Remove obligations with a rejected suffix until a greatest fixed point.
    initial = left[0],right[0]
    guards = [{},{}]
    for u, (in1,out1,end1,i1,o1,q1) in left[1].items():
        for v, (in2,out2,end2,i2,o2,q2) in right[1].items():
            if (in1 and not in2) or (end2 & ~end1) or (o2 and not o1) or (q2 and not q1):
                continue
            service = set()
            if o2:
                service.add((o1,o2))
            if in1:
                service.add((i1,i2))
            if q2:
                service.add((q1,q2))
            guards[0][u,v] = service
            if (in1,out1,end1,bool(i1),bool(o1),bool(q1)) != (in2,out2,end2,bool(i2),bool(o2),bool(q2)):
                continue
            guards[1][u,v] = service | ({(i1,i2)} if i1 else set())
    def contains(graph):
        valid=set(graph)
        while initial in valid:
            smaller={p for p in valid if graph[p]<=valid}
            if valid==smaller:
                return True
            valid=smaller
        return False
    return int(contains(guards[0]))+2*int(contains(guards[1]))

def main():
    sample=[automaton(i) for i in range(729)]
    hist=[0]*4
    for i, left in enumerate(sample):
        line=sys.stdin.readline().strip()
        if len(line)!=729:
            raise ValueError(f"invalid row {i}")
        for j, right in enumerate(sample):
            answer=expected(left,right)
            if str(answer)!=line[j]:
                raise ValueError(f"disagreement at {i} vs {j}, reference {answer}, implementation {line[j]}")
            hist[answer]+=1
    if sys.stdin.read().strip() or hist[2] or not all(hist[k] for k in (0,1,3)):
        raise ValueError("unexpected input or invalid inclusion")
    print(dict(systems=len(sample),comparisons=2*sum(hist),neither=hist[0],caller_only=hist[1],both=hist[3]))
if __name__=="__main__":
    main()
