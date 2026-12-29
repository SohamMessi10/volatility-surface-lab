"""Futures research invariants. No test depends on Yahoo or external data."""

import sys
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import numpy as np
import pytest

from volsurface.futures import STEP, Bar, Quote, add_quotes, fetch_bars, flow_change
from volsurface.residuals import levy_area


def test_area_has_orientation_and_is_scale_invariant():
    p = np.array([[2.0, 3.0], [3.0, 3.0], [3.0, 4.0]])
    area = levy_area(p)
    assert area > 0
    assert levy_area(p[:, ::-1]) == pytest.approx(-area)
    assert levy_area(p * [10, 0.1]) == pytest.approx(area)


@pytest.mark.parametrize(("bid", "ask", "expected"), [(99, 101, 5), (100, 102, 24), (98, 100, -19)])
def test_ofi_accounts_for_price_changes_and_equal_prices(bid, ask, expected):
    t = datetime(2026, 1, 5, tzinfo=UTC)
    old = Quote(t, 99, 101, 10, 12)
    new = Quote(t, bid, ask, 12, 9)
    assert flow_change(old, new) == expected


def test_quote_aggregation_has_no_lookahead_or_stale_fill(tmp_path):
    path = tmp_path / "quotes.csv"
    path.write_text(
        "timestamp,bid,ask,bid_size,ask_size\n"
        "2026-01-05T14:30Z,99,101,10,12\n"
        "2026-01-05T14:33Z,99,101,12,9\n"
        "2026-01-05T14:35Z,99,101,14,10\n"
        "2026-01-05T14:35:00.001Z,100,102,20,10\n"
    )
    t = datetime(2026, 1, 5, 14, 30, tzinfo=UTC)
    bars = [Bar(t + i * STEP, 6000, 23000, 110) for i in range(4)]
    start, a, b, c = add_quotes(bars, path)
    assert start.ofi is None
    assert a.ofi == 6
    assert a.queue == pytest.approx(4 / 24)
    assert b.ofi == 30
    assert c.ofi is None
    assert c.queue is None


def test_yahoo_joins_on_open_then_labels_close(monkeypatch):
    class Series:
        empty = False
        index = SimpleNamespace(is_unique=True)

        def __init__(self, ticker):
            self.ticker = ticker

        def dropna(self):
            return self

        def items(self):
            for i in range(-1, 3):
                if self.ticker == "ZN=F" and i == 1:
                    continue
                t = datetime(2026, 1, 5, 14, 30, tzinfo=UTC) + timedelta(minutes=5 * i)
                yield SimpleNamespace(to_pydatetime=lambda t=t: t), i + 100

    class Ticker:
        def __init__(self, ticker):
            self.ticker = ticker

        def history(self, **kwargs):
            assert kwargs["interval"] == "5m"
            assert not kwargs["auto_adjust"]
            return {"Close": Series(self.ticker)}

    monkeypatch.setitem(sys.modules, "yfinance", SimpleNamespace(Ticker=Ticker))
    result = fetch_bars("2026-01-05", "2026-01-06")
    assert [b.time.minute for b in result] == [35, 45]
    assert [b.es for b in result] == [100.0, 102.0]
