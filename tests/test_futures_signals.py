"""Regression tests for economic invariants of the residual model."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from volsurface.futures import STEP, Bar, demo
from volsurface.residuals import FIT, HISTORY, Estimate, analyze, outcome, report_data


@pytest.mark.parametrize(
    "stamp",
    [
        datetime(2024, 1, 2, 14, 30),
        datetime(2024, 1, 2, 14, 31, tzinfo=UTC),
        datetime(2024, 1, 2, 14, 30, 0, 1, tzinfo=UTC),
    ],
)
def test_clock_validation(stamp):
    with pytest.raises(ValueError, match="five-minute closes"):
        analyze([Bar(stamp, 10, 20, 30)], None)


def test_equal_instants():
    first = Bar(datetime.fromisoformat("2026-06-01T14:00Z"), 10, 20, 30)
    second = replace(first, time=datetime.fromisoformat("2026-06-01T10:00-04:00"))
    with pytest.raises(ValueError, match="strictly increasing"):
        analyze([first, second], None)


@pytest.mark.parametrize(("bid", "ask"), [(1, None), (0, 2), (float("nan"), 1), (2, float("inf"))])
def test_depth_validation(bid, ask):
    bar = Bar(datetime(2025, 1, 2, tzinfo=UTC), 10, 20, 30, bid, ask)
    with pytest.raises(ValueError, match="sizes together"):
        analyze([bar], None)


def test_calendar_granularity():
    when = datetime(2026, 1, 2, 14, 30, tzinfo=UTC)
    with pytest.raises(ValueError, match="schedule events"):
        analyze([Bar(when, 10, 20, 30)], [when + timedelta(seconds=1)])


@pytest.fixture(scope="module")
def observations():
    bars, news, _ = demo()
    return bars, analyze(bars, news)


def test_warmup(observations):
    bars, models = observations
    valid = [i for i in range(1, len(bars)) if bars[i].time - bars[i - 1].time == STEP]
    assert all(m is None for m in models[: valid[FIT]])
    assert models[valid[FIT]] is not None


def test_rank_start(observations):
    _, models = observations
    available = [m for m in models if m]
    assert all(m.rank is None for m in available[:HISTORY])
    assert available[HISTORY].rank is not None


def test_price_reconciliation(observations):
    bars, models = observations
    for i, m in enumerate(models):
        if m:
            assert m.fair + m.gap * bars[i - 1].nq / 10_000 == pytest.approx(bars[i].nq)


def test_notional_hedge(observations):
    bars, models = observations
    for bar, m in zip(bars, models, strict=True):
        if m:
            assert m.hedge * bar.es * 50 == pytest.approx(m.beta_es * bar.nq * 20)


def test_absent_calendar(observations):
    bars, _ = observations
    subset = bars[:155]
    absent = analyze(subset, None)[-1]
    checked = analyze(subset, [])[-1]
    assert absent.news is None
    assert checked.news is False
    assert replace(absent, news=False) == checked


def test_constant_depth(observations):
    bars, baseline = observations
    plain = [replace(b, bid_size=1, ask_size=1) for b in bars]
    result = analyze(plain, None)[-1]
    assert result.rank == baseline[-1].rank
    assert result.gap == pytest.approx(baseline[-1].gap)
    assert result.depth_rmse is None


def test_scale(observations):
    bars, models = observations
    result = analyze([replace(b, nq=b.nq * 2) for b in bars], None)[-1]
    assert result.gap == pytest.approx(models[-1].gap)
    assert result.rank == models[-1].rank
    assert result.fair == pytest.approx(2 * models[-1].fair)
    assert result.hedge == pytest.approx(2 * models[-1].hedge)


@pytest.fixture
def leg():
    first = Bar(datetime(2026, 6, 2, 14, 0, tzinfo=UTC), 100, 200, 110)
    entry = replace(first, time=first.time + STEP)
    end = replace(entry, time=entry.time + STEP, nq=202, es=101)
    model = Estimate(201, -50, 95, 1, 0, 1.5, None, None, None, None)
    return first, entry, end, model


@pytest.mark.parametrize(("ratio", "expected"), [(1.5, 2), (-1.5, -2), (-0.49, 0), (0.5, 1)])
def test_rounding(leg, ratio, expected):
    start, entry, end, model = leg
    result = outcome(start, entry, end, replace(model, hedge=ratio))
    assert result["contracts"] == expected


def test_factor_only_convergence(leg):
    start, entry, end, model = leg
    move = replace(end, nq=entry.nq, es=entry.es - 0.5)
    result = outcome(start, entry, move, model)
    assert result["remaining"] == pytest.approx(0)
    assert result["nq_pnl"] == 0
    assert result["es_unit"] == 25


def test_treasury_attribution(leg):
    start, entry, end, model = leg
    model = replace(model, beta_zn=1)
    baseline = outcome(start, entry, end, model)
    changed = outcome(start, entry, replace(end, zn=end.zn * 1.01), model)
    assert changed["remaining"] == pytest.approx(baseline["remaining"] - 100)
    for key in ("nq_pnl", "es_unit", "contracts"):
        assert changed[key] == baseline[key]


@pytest.mark.parametrize("delay", [0, 2, 12])
def test_missing_exit(leg, delay):
    start, entry, end, model = leg
    assert outcome(start, entry, replace(end, time=entry.time + delay * STEP), model) == {}


def test_trailing_session(observations):
    bars, _ = observations
    extra = replace(bars[-1], time=bars[-1].time + timedelta(days=1))
    report = report_data([*bars, extra], None, None)
    assert report["focus"] == len(report["rows"]) - 3
    assert "contracts" not in report["rows"][-2]
    assert "gap" not in report["rows"][-1]
