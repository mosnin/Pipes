#!/usr/bin/env python3
"""Emit only synthetic cases from the local Agent Core Pro installation."""
import json
from pathlib import Path

from agent_core.workflows.generate import generate

design = Path(__file__).resolve().parents[1] / "docs/product/studies/agent-cases.json"
files = generate(json.loads(design.read_text(encoding="utf-8")))
manifest = files["suite/manifest.json"]
assert manifest["provenance"] == "synthetic"
print(json.dumps([
    dict(row, split=split)
    for split in ("dev", "holdout", "canary")
    for row in files[f"suite/{split}/cases.json"]
]))
