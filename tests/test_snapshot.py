"""Tests for the daily snapshot, using the fake option chain from ``test_fetch``."""

from __future__ import annotations

import json
import math
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from test_fetch import make_ticker
from volsurface.market import load_market
from volsurface.snapshot import NEW_YORK, bill_rate, save_snapshot

AFTER_CLOSE = datetime(2026, 1, 1, 16, 30, tzinfo=NEW_YORK)  # matches test_fetch.NOW's date


def factory(last_trade="2026-01-01", irx=4.147):
    def make(symbol):
        ticker = make_ticker()
        close = irx if symbol == "^IRX" else 100.0
        ticker.history = lambda period: {"Close": {datetime.fromisoformat(last_trade): close}}
        return ticker

    return make


def test_bill_rate_matches_the_readme():
    assert bill_rate(0.04147) == pytest.approx(0.0423, abs=5e-5)
    assert bill_rate(0.0) == 0.0


def test_saves_once_a_day(tmp_path):
    path, _ = save_snapshot("SPY", tmp_path, now=AFTER_CLOSE, ticker_factory=factory())
    assert path == tmp_path / "SPY-2026-01-01.json"
    market = load_market(path)
    meta = json.loads((tmp_path / "SPY-2026-01-01.meta.json").read_text())
    assert meta["quotes"] == len(market.rows) > 0
    assert meta["rate"] == pytest.approx(0.0423, abs=5e-5)
    assert market.spec.r == pytest.approx(meta["rate"])
    assert "2026-01-31" in meta["expiries"]
    assert sorted(p.name for p in tmp_path.iterdir()) == [
        "SPY-2026-01-01.json",
        "SPY-2026-01-01.meta.json",
    ]
    again, message = save_snapshot("SPY", tmp_path, now=AFTER_CLOSE, ticker_factory=factory())
    assert again is None
    assert "already saved" in message


def test_skips_early_and_closed_days(tmp_path):
    early = datetime(2026, 1, 1, 13, 0, tzinfo=ZoneInfo("America/Los_Angeles"))  # 16:00 New York
    path, message = save_snapshot("SPY", tmp_path, now=early, ticker_factory=factory())
    assert path is None
    assert "16:00 in New York" in message
    path, message = save_snapshot(
        "SPY", tmp_path, now=AFTER_CLOSE, ticker_factory=factory(last_trade="2025-12-31")
    )
    assert path is None
    assert "no SPY trading" in message
    assert not list(tmp_path.iterdir())


def test_missing_rate_is_an_error(tmp_path):
    with pytest.raises(ValueError, match="T-bill"):
        save_snapshot("SPY", tmp_path, now=AFTER_CLOSE, ticker_factory=factory(irx=math.nan))
