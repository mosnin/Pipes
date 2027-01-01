#!/usr/bin/env python3
"""Cross-check the JS cell bounds with independent SciPy beta quantiles.

Run from the repository root with Node, npm dependencies and SciPy installed.
This script only reads synthetic counts and writes a short summary to stdout.
"""
import json
import subprocess

import numpy as np
from scipy.stats import beta

PROGRAM = """
const {createJiti}=require("jiti");
const {resolve}=require("node:path");
const load=createJiti(resolve("scripts/lower.cjs"),{alias:{"@":resolve("src")}});
const {simultaneousLower}=load("@/domain/cloud/stress/binomial");
const rows=[];
for (const n of [1,2,8,16,24,32,36,48,63,72,96,100,128,192,224,255,256,300,384,512]) {
  for (const cells of [1,3,6,9,12,15,24,30,48,66,96,192]) {
    for (const family of [1,2,3,4,7,8,16,32,48,64]) {
      for (let k=0;k<=n;k++) rows.push([n,k,cells*family,simultaneousLower(n,k,cells,family)]);
    }
  }
}
process.stdout.write(JSON.stringify(rows));
"""


def main():
    rows = json.loads(subprocess.check_output(["node", "-e", PROGRAM]))
    trials, passes, cells, actual = np.asarray(rows).T
    expected = np.zeros_like(actual)
    positive = passes > 0
    expected[positive] = beta.ppf(
        .05 / cells[positive], passes[positive],
        trials[positive] - passes[positive] + 1
    )
    error = expected - actual
    if not ((error >= -1e-14) & (error <= 1.00001e-6)).all():
        raise ValueError("Bound exceeds reference or has excess rounding error")
    print(f"{len(rows)} limits verified. Maximum rounding difference {error.max():.12g}.")


if __name__ == "__main__":
    main()
