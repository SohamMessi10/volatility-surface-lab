"""Check the offline browser implementation against the NumPy reference, if Node is installed."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from volsurface.futures import demo
from volsurface.residuals import report_data


def test_browser_csv_fit_matches_python():
    node = shutil.which("node")
    if node is None:
        pytest.skip("Install Node to compare the browser and Python implementations")
    bars, events, _ = demo()
    calendar = "timestamp\n" + "".join(f"{t.isoformat()}\n" for t in events)
    csv = "timestamp,es,nq,zn,bid_size,ask_size\n" + "".join(
        f"{b.time.isoformat()},{b.es},{b.nq},{b.zn},{b.bid_size},{b.ask_size}\n" for b in bars
    )
    importer = Path(__file__).resolve().parents[1] / "src/volsurface/replay/import.js"
    script = """
    const {buildPriceFeed} = require(process.argv[1]);
    const [csv,calendar] = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    process.stdout.write(JSON.stringify(buildPriceFeed(csv,calendar)));
    """
    actual = json.loads(
        subprocess.check_output(
            [node, "-e", script, str(importer)], input=json.dumps([csv, calendar]), text=True
        )
    )
    expected = report_data(bars, events, None)
    for key in ("focus", "fit", "history"):
        assert actual[key] == expected[key]
    assert actual["prior_gaps"] == pytest.approx(expected["prior_gaps"], abs=1e-9)
    for js, py in zip(actual["rows"], expected["rows"], strict=True):
        assert js == pytest.approx(py, abs=1e-9)
