"""Independent continuous-time oracle. Run python3 -B scripts/verify-continuous.py
in the checkout with npm dependencies and mpmath installed. The reference uses
an analytic complex scalar solution. No numerical time-stepper or bound from
Fabric1 participates in that calculation.
"""
from bisect import bisect_right
import json
from pathlib import Path
from random import Random
from subprocess import run
import mpmath as m

BRIDGE = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("@/domain/studio/assemble");
const {reach}=j("@/domain/studio/continuous/solver");
const {play}=j("@/domain/studio/continuous/play");
const {book,component,constant,stock,flow,read,outside,wire,carry}=j("@/domain/studio/examples/helpers");
const graph=book(16,.05,"s",component("frame","Test rotor","A driven instrument with shared calibration.",
  [constant("drag","Attenuation",1,"1/s"),constant("spin","Rotation",1,"1/s"),
    constant("bias","Calibration",0,"m"),constant("unitrate","Unit rate",1,"1/s"),
    stock("x","X","bias","m"),stock("y","Y","-bias","m"),outside(),
    flow("dx","Change X","-drag * x - spin * y + bias * unitrate","m/s"),
    flow("dy","Change Y","spin * x - drag * y + 2 * bias * unitrate","m/s"),
    read("sensor","Instrument","x - 0.7 * y + bias","m")],
  [...carry("outside","dx","x"),...carry("outside","dy","y"),
    ...["dx","dy"].flatMap(t=>["drag","spin","x","y","bias","unitrate"].map(k=>wire(k,t))),
    ...["x","y","bias"].map(k=>wire(k,"sensor"))]));
const a=assemble(graph);
for(const settings of JSON.parse(readFileSync(0,"utf8"))){
  const v=reach(a,settings);
  const p=play(a,v,{driver:"peak"});
  console.log(JSON.stringify({study:v.checks[0],forward:p.readings[0]}));
}
"""

m.mp.dps=90
tol=m.mpf("1e-67")
num=lambda x: m.mpf(str(x))
C=m.mpc(1,"0.7")
Z=m.mpc(1,-1)
B=m.mpc(1,2)


def cases(count):
    rng=Random(44913)
    for i in range(count):
        rates=[{"state":st,"channel":ch,"rate":rng.choice([-2,-.25,.4,1.6])}
               for ch in ["field","servo"] for st in ["x","y"]]
        yield {"duration":rng.choice([1,3,6,7.5,12]),"intervals":rng.choice([8,16,32,64,128]),
               "settings":{"spin":rng.choice([0,.5,-1.21,2,4.7,-6.2]),"drag":rng.choice([-.05,0,.32,1,2.7])},
               "rates":rates,
               "targets":[{"path":"sensor","lo":-rng.choice([2,5,9,20]),"hi":rng.choice([3,4,7,12])}],
               "inputs":[{"path":"bias","lo":-.4,"hi":.23}],
               "starts":[{"path":"x","lo":-.34,"hi":.19},{"path":"y","lo":-.9,"hi":1.1}]}


def limits(x):
    lo,hi=num(x["lo"]),num(x["hi"])
    return (lo+hi)/2,(hi-lo)/2


def validate(plan,study,forward):
    omega=num(plan["settings"]["spin"])
    drag=num(plan["settings"]["drag"])
    z=m.mpc(-drag,omega)
    n=plan["intervals"]
    h=num(plan["duration"])/n
    target=plan["targets"][0]
    lo,hi=num(target["lo"]),num(target["hi"])
    def rotation(t):
        return m.exp(z*t)

    def integral(t):
        return (rotation(t)-1)/z if z else t

    channels=[m.mpc(num(a["rate"]),num(b["rate"])) for a,b in zip(plan["rates"][::2],plan["rates"][1::2])]

    def unsigned(coef):
        # Integrate the absolute value exactly between consecutive zeroes
        # of the cosine, including negative angular velocities.
        if not omega or not coef:
            return lambda t,g:abs(m.re(coef*g))
        a,b=sorted([m.arg(coef),m.arg(coef)+omega*h*n])
        first=int(m.floor(a/m.pi))-1
        last=int(m.ceil(b/m.pi))+1
        roots=sorted(t for k in range(first,last+1) if
                     0<(t:=((k+m.mpf(".5"))*m.pi-m.arg(coef))/omega)<h*n)
        values=[m.re(coef*integral(t)) for t in [0]+roots]
        totals=[m.mpf("0")]
        for x,y in zip(values,values[1:]):
            totals.append(totals[-1]+abs(y-x))
        def bound(t,g):
            j=bisect_right(roots,t)
            return totals[j]+abs(m.re(coef*g)-values[j])
        return bound

    kernel=[unsigned(C*x) for x in channels]
    spread=list(map(limits,plan["inputs"]+plan["starts"]))
    def support(t):
        e,g=rotation(t),integral(t)
        coeff=[m.re(C*(e*Z+g*B))+1,m.re(C*e),m.re(C*e*1j)]
        center=sum(w*x for w,(x,_) in zip(coeff,spread))
        radius=sum(abs(w)*rad for w,(_,rad) in zip(coeff,spread))
        return center-radius,center+radius,sum(f(t,g) for f in kernel)

    def replay(w,scale=1):
        t=num(w["time"])
        bias,x,y=(num(q["value"]) for q in w["set"])
        state=rotation(t)*(bias*Z+m.mpc(x,y))+integral(t)*B*bias
        cursor=0
        for s in w["schedule"]:
            assert cursor==s["from"]<s["until"]<=w["i"]
            assert len(s["levels"])==len(channels) and set(s["levels"])<={-1,0,1}
            cursor=s["until"]
            df=integral(t-s["from"]*h)-integral(t-s["until"]*h)
            state+=df*sum(amp*level*scale for amp,level in zip(channels,s["levels"]))
        assert cursor==w["i"] and t==cursor*h
        return m.re(C*state)+bias
    for name in ("peak","trough","firstViolation"):
        w=study[name]
        if not w:
            continue
        actual=replay(w)
        if w["side"]=="low":
            assert actual<=num(w["atMost"])+tol
        else:
            assert actual+tol>=num(w["atLeast"])
        if name=="peak":
            assert num(forward["low"])-tol<=actual<=num(forward["high"])+tol
        if name=="firstViolation":
            assert actual<lo or actual>hi
    r=study["reserve"]
    if r["failsAbove"] is not None:
        scale=num(r["failsAbove"])+m.mpf("1e-12")
        value=replay(r["driver"],scale)
        assert value<lo or value>hi
    splits=17
    for k in range(n*splits+1):
        x,y,dist=support(h*k/splits)
        cell=study["cells"][min(n-1,k//splits)]
        assert num(cell["low"])-tol<=x-dist<=y+dist<=num(cell["high"])+tol
        if r["safeThrough"] is not None:
            mult=num(r["safeThrough"])
            assert lo-tol<=x-mult*dist<=y+mult*dist<=hi+tol
        if k%splits==0:
            s=study["points"][k//splits]
            assert num(s["low"])-tol<=x-dist<=num(s["minimum"])+tol
            assert num(s["maximum"])-tol<=y+dist<=num(s["high"])+tol
    return n*splits+1


if __name__=="__main__":
    plans=list(cases(96))
    raw=run(["node","--input-type=module","-e",BRIDGE],cwd=Path(__file__).resolve().parents[1],
            check=True,input=json.dumps(plans),text=True,stdout=-1)
    total=0
    results={}
    for i,(plan,line) in enumerate(zip(plans,raw.stdout.splitlines(),strict=True)):
        data=json.loads(line)
        try:
            total+=validate(plan,**data)
        except AssertionError:
            print("Check case",i,plan)
            raise
        label=data["study"]["status"]
        results[label]=results.get(label,0)+1
    print(len(plans),"analytical cases",total,"points checked at 90 digits",results)
