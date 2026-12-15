"""The browser (web/engine.js) and Python (sehat/engine.py) engines must agree exactly.
Skipped automatically when Node.js is not installed."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from sehat import SehatEngine

ROOT = Path(__file__).resolve().parents[1]
QUERIES = [
    "I have fever, cough, sore throat and body ache",
    "vomiting and loose motions after eating street food",
    "headache, dizziness and blurred vision",
    "I have a headache and cough but no fever",
    "coughing blood and severe chest pain",
    "I want to die",
    "fever",
    "feeling tired, thirsty and urinating a lot",
    "",
]
JS = """
const E = require(%r); const fs = require('fs');
const e = new E(JSON.parse(fs.readFileSync(%r)), JSON.parse(fs.readFileSync(%r)));
console.log(JSON.stringify(%s.map(q => e.analyze(q))));
"""


def _close(a, b, tol=1e-9):
    if isinstance(a, float) or isinstance(b, float):
        return abs(a - b) <= tol
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(_close(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(_close(x, y) for x, y in zip(a, b))
    return a == b


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_python_and_js_engines_are_identical():
    script = JS % (str(ROOT / "web/engine.js"), str(ROOT / "web/model.json"), str(ROOT / "web/knowledge.json"), json.dumps(QUERIES))
    js = json.loads(subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout)
    py = SehatEngine()
    for q, j in zip(QUERIES, js):
        p = json.loads(json.dumps(py.analyze(q)))
        assert _close(p, j), f"engines disagree on: {q!r}"
