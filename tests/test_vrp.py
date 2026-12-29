"""Tests for the variance risk premium study. All prices here are made up."""

from __future__ import annotations

import json
import math
from datetime import date, datetime, timedelta

import numpy as np
import pytest

from volsurface import vrp
from volsurface.vrp import CYCLE, HOLD, Prices, build_trades


def make_prices(n=400, daily=0.01, vix=20.0, start=date(2015, 1, 1), seed=None):
    """Alternating +/- ``daily`` log returns (realized vol is exact), or random with a seed."""
    r = daily * np.where(np.arange(n - 1) % 2 == 0, 1.0, -1.0)
    if seed is not None:
        r = np.random.default_rng(seed).normal(0, daily, n - 1)
    index = 100 * np.exp(np.concatenate([[0.0], np.cumsum(r)]))
    dates = tuple(start + timedelta(days=i) for i in range(n))
    return Prices(dates, index, np.full(n, float(vix)))


def test_profit_matches_hand_calculation():
    t = build_trades(make_prices())
    rv = 100 * 0.01 * math.sqrt(252)
    np.testing.assert_allclose(t.realized, rv)
    np.testing.assert_allclose(t.gross, (400 - rv**2) / 40)
    np.testing.assert_allclose(t.always(1.0), t.gross - 1.0)


def test_fairly_priced_variance_earns_zero():
    t = build_trades(make_prices(vix=100 * 0.01 * math.sqrt(252)))
    np.testing.assert_allclose(t.gross, 0.0, atol=1e-10)


def test_trades_do_not_overlap_and_enter_after_the_signal():
    p = make_prices()
    t = build_trades(p)
    pos = {d: i for i, d in enumerate(p.dates)}
    assert pos[t.entry[0]] == HOLD + 1
    for e, x in zip(t.entry, t.expiry, strict=True):
        assert pos[x] - pos[e] == HOLD
    for x, e in zip(t.expiry, t.entry[1:], strict=False):
        assert pos[e] - pos[x] == 1


def test_no_look_ahead():
    """Changing prices after the signal day must not change the filter decision."""
    p = make_prices(seed=1, vix=16)
    base = build_trades(p)
    cut = p.dates.index(base.entry[5])  # signal day is cut - 1
    index, vix = p.index.copy(), p.vix.copy()
    index[cut:] *= np.linspace(1.5, 3.0, index.size - cut)
    vix[cut:] = 90.0
    moved = build_trades(Prices(p.dates, index, vix))
    np.testing.assert_array_equal(base.filter_on[:6], moved.filter_on[:6])
    np.testing.assert_array_equal(base.gross[:5], moved.gross[:5])
    assert moved.gross[5] != base.gross[5]


def test_entry_day_return_is_not_earned():
    """A jump into the entry close is known when the trade is struck, so it is not in the P&L."""
    p = make_prices()
    e = p.dates.index(build_trades(p).entry[3])
    into, after = p.index.copy(), p.index.copy()
    into[e:] *= 1.2
    after[e + 1 :] *= 1.2
    rv = [build_trades(Prices(p.dates, x, p.vix)).realized[3] for x in (p.index, into, after)]
    assert rv[1] == pytest.approx(rv[0])
    assert rv[2] > 2 * rv[0]


def test_filter_and_flat_cycles_cost_nothing():
    off = build_trades(make_prices(vix=10))  # below the 15.9 realized
    assert not off.filter_on.any()
    np.testing.assert_array_equal(off.filtered(2.0), 0.0)
    on = build_trades(make_prices(vix=20))
    assert on.filter_on.all()
    np.testing.assert_array_equal(on.filtered(2.0), on.always(2.0))


def test_period_limits():
    p = make_prices()
    first, last = p.dates[100], p.dates[300]
    t = build_trades(p, first, last)
    assert t.entry[0] == first
    assert t.expiry[-1] <= last
    assert build_trades(p, first, last, offset=3).entry[0] == p.dates[103]
    with pytest.raises(ValueError, match="no complete trade"):
        build_trades(p, p.dates[-5])


def test_bootstrap_blocks_and_interval():
    idx = vrp.bootstrap_index(50)
    assert idx.shape == (vrp.RESAMPLES, 50)
    assert np.all((idx[:, 1] - idx[:, 0]) % 50 == 1)
    np.testing.assert_array_equal(idx, vrp.bootstrap_index(50))
    x = np.random.default_rng(2).normal(1.0, 2.0, 400)
    lo, hi = vrp.summarize(x, vrp.bootstrap_index(400))["mean_ci95"]
    assert lo < x.mean() < hi
    assert hi - lo == pytest.approx(2 * 1.96 * x.std() / 20, rel=0.2)


def test_drawdown_counts_from_zero():
    s = vrp.summarize(np.array([-3.0, 1.0, 5.0, -4.0, -2.0, 1.0]), vrp.bootstrap_index(6))
    assert s["max_drawdown"] == 6.0
    assert s["worst"] == -4.0


@pytest.mark.filterwarnings("ignore:invalid value")  # constant profits have no Sharpe ratio
def test_study_verdicts():
    rich = vrp.study(make_prices(800, vix=30), date.min, date.max)
    assert rich["always_short_passes"]
    poor = vrp.study(make_prices(800, vix=16), date.min, date.max)  # 0.1 gross, below cost
    assert poor["always_short"]["0"]["mean"] > 0
    assert not poor["always_short_passes"]


@pytest.mark.parametrize(
    ("index", "vix", "match"),
    [
        ([1.0, -1.0], [1.0, 1.0], "index"),
        ([1.0, 1.0], [math.nan, 1.0], "vix"),
        ([1.0], [1.0], "same length"),
    ],
)
def test_bad_prices_rejected(index, vix, match):
    with pytest.raises(ValueError, match=match):
        Prices((date(2020, 1, 1), date(2020, 1, 2)), np.array(index), np.array(vix))


def test_merge_limits_missing_days():
    days = [date(2020, 1, 1) + timedelta(days=i) for i in range(400)]
    full = dict.fromkeys(days, 10.0)
    p, missing = vrp.merge(full, {d: 20.0 for d in days[1:]})
    assert (len(p.dates), missing) == (399, 1)
    with pytest.raises(ValueError, match="no VIX close"):
        vrp.merge(full, {d: 20.0 for d in days[10:]})


class FakeTicker:
    """Mimics ``yfinance.Ticker(...).history``: a frame-like dict of a date -> close mapping."""

    last = vrp.FINAL_END

    def __init__(self, symbol):
        self.level = 20.0 if symbol == "^VIX" else 3000.0

    def history(self, start, end, auto_adjust):
        assert auto_adjust is False
        d, out = datetime.fromisoformat(start), {}
        rng = np.random.default_rng(3)
        while d < datetime.fromisoformat(end) and d.date() <= self.last:
            if d.weekday() < 5:
                out[d] = self.level * math.exp(rng.normal(0, 0.005))
            d += timedelta(days=1)
        return {"Close": out}


def test_yahoo_must_reach_the_end_date():
    prices, missing = vrp.fetch_yahoo(FakeTicker)
    assert prices.dates[-1] == vrp.FINAL_END
    assert missing == 0

    class Short(FakeTicker):
        last = date(2026, 6, 1)

    with pytest.raises(ValueError, match="expected closes up to"):
        vrp.fetch_yahoo(Short)


def test_final_runs_once_and_checks_the_data(tmp_path, capsys):
    prices, _ = vrp.fetch_yahoo(FakeTicker)
    data, out = tmp_path / "data", tmp_path / "out"
    digest = vrp.write_prices(prices, data / "vrp-final.csv")
    out.mkdir()
    (out / "manifest-final.json").write_text(json.dumps({"sha256": digest}))
    args = ["final", "--data-dir", str(data), "--out-dir", str(out)]
    assert vrp.main(args) == 0
    result = json.loads((out / "results-final.json").read_text())
    assert result["first_entry"] >= "2019-01-01"
    assert result["trades"] == pytest.approx(2080 / CYCLE, abs=2)
    assert vrp.main(args) == 3
    assert "run once" in capsys.readouterr().err

    (out / "results-final.json").unlink()
    with (data / "vrp-final.csv").open("a") as fh:
        fh.write("2026-12-25,1,1\n")
    assert vrp.main(args) == 3
    assert "checksum" in capsys.readouterr().err
