"""Independent coupled-equation reference for the gantry example.

Run with Python 3.10+, NumPy and SciPy. No network or workspace access.
Uses the mass matrix instead of the eliminated equations in the TypeScript
dynamics engine. A sixth state independently integrates net mechanical power.
"""
from hashlib import sha256
from pathlib import Path
from itertools import product
from math import sin, cos
import json
import numpy as np
from scipy.integrate import solve_ivp

root = Path(__file__).resolve().parents[1]
source = (root / "docs/product/review/crane-protocol.json").read_bytes()
assert sha256(source).hexdigest() == "1c9c70d2192801515d66e9a78c3e5361200003706ef8c8989a5f524afb2804f6"
spec = json.loads(source)
model, limits, plan = spec["model"], spec["criteria"], spec["request"]
record = json.loads((root / "connectors/mlflow/examples/crane.json").read_bytes())
assert record["format"] == "fabric1.evidence.v9" and record["dt"] == model["dt"]
axes = [list(range(3)), list(range(3)), list(range(3))]
levels = [model["nominalGain"], *plan["axes"][0]["values"]]
conditions = plan["design"] + plan["validation"]
cases = {(t["model"], t["condition"], t["phase"] == "finer"): t for t in record["cases"]}
threshold = [limits[k] for k in ("maxIntegral", "maxAngle", "maxLateError", "maxLateSpeed", "maxSpeed")]
peak = np.zeros(6)
drift = np.zeros(6)
work_error = 0
trials = 0
decisions = 0
sample_checked = 0


def reference(choice, condition):
    global work_error
    rating, cart, tau, _ = model["drive"][choice[0]]
    angle_gain, rate_gain, damping, _ = model["control"][choice[1]]
    prop = levels[choice[2]]
    load, cable = condition["payload"], condition["length"]
    gravity, goal = model["gravity"], model["goal"]
    friction, pivot = model["drag"], model["damping"] * load * cable**2

    def ode(_t, state):
        x, speed, angle, rate, force, _ = state
        demand = prop * (goal - x) - damping * speed + angle_gain * angle + rate_gain * rate
        cross = load * cable * cos(angle)
        rhs = [force - friction * speed + load * cable * rate**2 * sin(angle),
               -load * gravity * cable * sin(angle) - pivot * rate]
        accel, turn = np.linalg.solve([[cart + load, cross], [cross, load * cable**2]], rhs)
        applied = min(rating, max(-rating, demand))
        power = force * speed - friction * speed**2 - pivot * rate**2
        return [speed, accel, rate, turn, (applied - force)/tau, power]

    grid = np.linspace(0, model["stop"], round(2 * model["stop"] / model["dt"]) + 1)
    run = solve_ivp(ode, [0, model["stop"]], np.zeros(6), t_eval=grid,
                    method="DOP853", rtol=1e-11, atol=1e-13, max_step=0.08)
    assert run.success
    x, v, theta, omega, actuator, net_work = run.y
    load_speed = v + cable * omega * np.cos(theta)
    vertical = cable * omega * np.sin(theta)
    energy = (.5 * cart * v**2 + .5 * load * (load_speed**2 + vertical**2)
              + load * gravity * cable * (1 - np.cos(theta)))
    work_error = max(work_error, float(max(abs(energy - net_work))))
    assert work_error < 1e-6
    error = abs(x + cable * np.sin(theta) - goal)
    speed = abs(load_speed)
    power = abs(actuator * v)

    def stats(stride):
        t = grid[::stride]
        late = t >= limits["from"]
        def area(values):
            a = values[::stride]
            return float(np.dot(a[1:] + a[:-1], np.diff(t))) * .5
        return np.array([area(error), max(abs(theta[::stride])), max(error[::stride][late]),
                         max(speed[::stride][late]), max(speed[::stride]), area(power)])
    return stats(2), stats(1)


def check(index, choice, condition):
    global peak, drift, trials, decisions, sample_checked
    best = []
    for fine, truth in enumerate(reference(choice, conditions[condition])):
        row = cases[index, condition, bool(fine)]
        observed = np.array(row["values"])
        absolute = abs(truth - observed)
        peak = np.maximum(peak, absolute)
        drift = np.maximum(drift, absolute / np.maximum(abs(truth), 1e-9))
        # Compare the acceptance decision for every criterion at each clock.
        breached = np.flatnonzero(truth[:5] > threshold).tolist()
        assert breached == row["breaches"], (index, condition, fine, truth, observed, breached, row["breaches"])
        assert row["ok"] == (not breached)
        best.append((not breached, float(truth[0])))
        trials += 1
        decisions += len(threshold)
        sample_checked += len(observed)
    return best


passing = []
for i, choice in enumerate(product(*axes)):
    drive, controller, gain = choice
    cost = model["drive"][drive][3] + model["control"][controller][3]
    row = record["architecture"]["designs"][i]
    assert row["choices"] == list(choice) and row["rank"] == str(i) and row["cost"] == cost
    series = [pair for c in range(len(plan["design"])) for pair in check(i, choice, c)]
    if all(ok for ok, _ in series):
        passing.append((cost, max(value for _, value in series), i))
selected = min(passing)[-1]
assert selected == record["selected"]
frontier = [i for price, err, i in sorted(passing)
            if not any(c <= price and e <= err and (c < price or e < err)
                       for c, e, _ in passing)]
assert frontier == record["architecture"]["frontier"]
for i in [0, selected]:
    for c in range(len(plan["design"]), len(conditions)):
        pairs = check(i, record["architecture"]["designs"][i]["choices"], c)
        if i == selected:
            assert all(ok for ok, _ in pairs)
assert len(cases) == len(record["cases"]) == trials
print(json.dumps(dict(protocol=sha256(source).hexdigest(), solver="SciPy DOP853, coupled mass matrix",
                      screening=len(record["models"]), trials=trials, criteria=decisions, readings=sample_checked,
                      passing=passing, selected=selected, frontier=frontier, energyErrorJ=work_error,
                      maxAbsoluteErrors=peak.tolist(), maxRelativeErrors=drift.tolist()), indent=2))
