"""Futures research invariants. No test depends on Yahoo or external data."""

import json
import sys
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import numpy as np
import pytest

from volsurface.futures import STEP, Bar, Quote, add_quotes, demo, fetch_bars, flow_change
from volsurface.residuals import FIT, HISTORY, analyze, levy_area, outcome, report_data
from volsurface.stat_arb import main


@pytest.fixture(scope="module")
def sample():
    bars, news, focus = demo()
    return bars, news, focus, analyze(bars, news)


def test_example_matches_rounding_and_leg_pnl(sample):
    bars, _, i, estimates = sample
    entry = bars[i]
    m = estimates[i]
    assert round(m.gap, 1) == -5.0
    assert round(m.rank) == 93
    assert round(m.hedge, 2) == 1.89
    assert m.area > 0
    assert entry.queue == pytest.approx(-0.04)
    assert m.depth_rmse < m.rmse
    assert m.news is False
    result = outcome(bars[i - 1], entry, bars[i + 1], m)
    assert result["contracts"] == 2
    assert result["nq_pnl"] == -360
    assert result["es_unit"] * result["contracts"] == 625
    assert result["nq_pnl"] + 2 * result["es_unit"] == 265
    # A new one-bar error is different from the remainder of the entry gap.
    assert abs(result["remaining"]) < 0.03
    assert estimates[i + 1].gap > 4


def test_fit_rank_and_rmse_do_not_see_future(sample):
    bars, news, i, estimates = sample
    modified = [*bars[:i], replace(bars[i], nq=bars[i].nq + 75, bid_size=500)]
    fitted = analyze(modified, news)
    assert estimates[:i] == fitted[:i]
    old, new = estimates[i], fitted[-1]
    assert new.fair == old.fair
    assert new.rmse == old.rmse
    assert new.depth_rmse == old.depth_rmse
    assert new.gap != old.gap
    assert new.rank == 100
    previous = [m.gap for m in estimates[:i] if m][-HISTORY:]
    assert old.rank == pytest.approx(100 * sum(abs(x) < abs(old.gap) for x in previous) / HISTORY)
    assert old.rmse == pytest.approx(np.sqrt(np.mean(np.square(previous))))


def test_calendar_boundaries_and_gaps(sample):
    bars, news, _, estimates = sample
    i = next(i for i, b in enumerate(bars) if b.time == news[-1])
    assert [s.news for s in estimates[i - 2 : i + 5]] == [
        False,
        True,
        True,
        True,
        True,
        True,
        False,
    ]
    j = next(j for j in range(i, 0, -1) if bars[j].time - bars[j - 1].time != STEP)
    assert estimates[j] is None
    assert estimates[j + 1].area is None
    assert outcome(bars[j - 2], bars[j - 1], bars[j], estimates[j - 1]) == {}


def test_neutral_singular_and_missing_book(sample):
    bars, _, i, _ = sample
    flat = [replace(b, zn=110) for b in bars[: FIT + 5]]
    assert all(m is None for m in analyze(flat, []))
    no_book = [replace(b, bid_size=None, ask_size=None) for b in bars[: i + 1]]
    m = analyze(no_book, None)[-1]
    assert m.rank is not None
    assert m.depth_rmse is None
    assert m.news is None
    assert not outcome(bars[i - 1], bars[i], bars[i + 1], replace(m, gap=0))["contracts"]
    reversed_trade = outcome(bars[i - 1], bars[i], bars[i + 1], replace(m, gap=5))
    assert reversed_trade["nq_pnl"] == 360
    assert reversed_trade["es_unit"] == -312.5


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


def test_report_data_excludes_last_unobserved_outcome(sample):
    bars, _, _, _ = sample
    data = report_data(bars, None, None)
    assert data["focus"] == len(data["rows"]) - 2
    assert "remaining" not in data["rows"][-1]
    assert data["rows"][-2]["news"] is None


def test_report_distribution_reconstructs_every_rank_before_adding_current_gap(sample):
    bars, news, focus, estimates = sample
    data = report_data(bars, news, focus)
    start = len(bars) - len(data["rows"])
    history = data["prior_gaps"].copy()
    assert history == [m.gap for m in estimates[:start] if m is not None][-HISTORY:]
    for row in data["rows"]:
        if "gap" not in row:
            continue
        past = history[-HISTORY:]
        if len(past) == HISTORY:
            smaller = sum(abs(gap) < abs(row["gap"]) for gap in past)
            assert row["rank"] == 100 * (smaller / HISTORY)
        else:
            assert row["rank"] is None
        history.append(row["gap"])


def test_cli_local_csv_and_simulation(tmp_path, sample):
    bars, _, _, _ = sample
    path = tmp_path / "out" / "replay.html"
    inputs = tmp_path / "bars.csv"
    inputs.write_text(
        "timestamp,es,nq,zn\n"
        + "".join(f"{b.time.isoformat()},{b.es},{b.nq},{b.zn}\n" for b in bars)
    )
    assert main(["--bars", str(inputs), "-o", str(path)]) == 0
    html = path.read_text(encoding="utf-8")
    payload = json.loads(html.split('type="application/json">', 1)[1].split("</script>", 1)[0])
    assert payload["source"] == "CSV"
    assert payload["rows"][-1]["queue"] is None
    assert "demo" not in payload
    assert 'href="index.html"' not in html
    explorer = path.with_name("index.html")
    explorer.write_bytes(b"<title>Original options explorer</title>")
    assert main(["--simulate", "--link-options", "-o", str(path)]) == 0
    assert explorer.read_bytes() == b"<title>Original options explorer</title>"
    html = path.read_text(encoding="utf-8")
    assert '"simulation":true' in html
    assert 'href="index.html"' in html
    assert "<script src=" not in html
    assert "data:font/woff2;base64," in html
    assert "SIL OPEN FONT LICENSE" in html
    assert "{{" not in html


def test_optional_demo_keeps_market_data_and_simulation_separate(tmp_path, sample):
    bars, _, _, _ = sample
    path = tmp_path / "replay.html"
    inputs = tmp_path / "bars.csv"
    inputs.write_text(
        "timestamp,es,nq,zn\n"
        + "".join(f"{b.time.isoformat()},{b.es},{b.nq},{b.zn}\n" for b in bars)
    )
    assert main(["--bars", str(inputs), "--include-demo", "-o", str(path)]) == 0
    html = path.read_text(encoding="utf-8")
    market = json.loads(html.split('type="application/json">', 1)[1].split("</script>", 1)[0])
    example = market["demo"]
    assert market["source"] == "CSV"
    assert not market["simulation"]
    assert example["source"] == "simulated"
    assert example["simulation"]
    assert market["prior_gaps"] == example["prior_gaps"]
    assert market["focus"] == len(market["rows"]) - 2
    assert all(r["queue"] is None and r.get("news") is None for r in market["rows"])
    r = example["rows"][example["focus"]]
    assert r["queue"] == pytest.approx(-0.04)
    assert r["news"] is False
    assert r["nq_pnl"] + r["contracts"] * r["es_unit"] == 265


@pytest.mark.parametrize(
    "data",
    [
        "timestamp,es,nq\n",
        "timestamp,es,nq,zn\n2026-01-05T14:30,5,5,5\n",
        "timestamp,es,nq,zn\n2026-01-05T14:31Z,5,5,5\n",
        "timestamp,es,nq,zn\n2026-01-05T14:30Z,nan,5,5\n",
        "timestamp,es,nq,zn\n2026-01-05T14:30Z,5,5,5\n2026-01-05T14:30Z,6,6,6\n",
        "timestamp,es,nq,zn,bid_size\n2026-01-05T14:30Z,5,5,5,1\n",
        "timestamp,es,nq,zn\n2026-01-05T14:30Z,5,5,5\n",
    ],
)
def test_invalid_input_does_not_create_output(data, tmp_path, capsys):
    path = tmp_path / "bad.csv"
    out = tmp_path / "never.html"
    path.write_text(data)
    assert main(["--bars", str(path), "-o", str(out)]) == 3
    assert "volsurface.stat_arb: error:" in capsys.readouterr().err
    assert not out.exists()


def test_cli_rejects_conflicting_sources(tmp_path):
    output = tmp_path / "replay.html"
    with pytest.raises(SystemExit) as exc:
        main(["--bars", "bars.csv", "--yahoo", "2026-01-01", "2026-01-15", "-o", str(output)])
    assert exc.value.code == 2
    assert not output.exists()


def test_cli_does_not_overwrite_source_files(tmp_path, capsys):
    data = tmp_path / "bars.csv"
    data.write_bytes(b"timestamp,es,nq,zn\n")
    assert main(["--bars", str(data), "-o", str(data)]) == 3
    assert "output must differ" in capsys.readouterr().err
    assert data.read_bytes() == b"timestamp,es,nq,zn\n"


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


def test_default_research_shell_is_import_only(tmp_path):
    path = tmp_path / "desk.html"
    assert main(["-o", str(path)]) == 0
    text = path.read_text()
    payload = json.loads(text.split('type="application/json">', 1)[1].split("</script>", 1)[0])
    assert payload["empty"]
    assert not payload["simulation"]
    assert not payload["rows"]
    assert "demo" not in payload
    assert "dailyCSV" not in payload
    assert "function rangeStudy(" in text
    assert "function priorForecasts(" in text


def test_daily_data_cannot_inject_html_or_overwrite_csv(tmp_path):
    path = tmp_path / "desk.html"
    csv = tmp_path / "daily.csv"
    data = "date,open,high,low,close\n</script><script>unexpected()</script>"
    csv.write_text(data)
    assert main(["--daily", str(csv), "-o", str(csv)]) == 3
    assert csv.read_text() == data
    assert main(["--daily", str(csv), "-o", str(path)]) == 0
    text = path.read_text()
    assert "<script>unexpected()" not in text
    payload = json.loads(text.split('type="application/json">', 1)[1].split("</script>", 1)[0])
    assert payload["dailyCSV"] == data
