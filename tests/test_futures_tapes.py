"""Local market input contracts. All observations in this file are synthetic."""

import sys
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from volsurface.futures import STEP, Bar, add_quotes, fetch_bars, read_bars, read_news


def test_repeated_wall_clock(tmp_path):
    path = tmp_path / "news.csv"
    path.write_text("timestamp\n2026-11-01T01:30-04:00\n2026-11-01T01:30-05:00\n")
    first, second = read_news(path)
    assert second - first == 12 * STEP
    assert first.tzinfo == second.tzinfo == UTC


def test_news_utc_order(tmp_path):
    path = tmp_path / "news.csv"
    path.write_text("timestamp\n2026-01-05T09:30-05:00\n2026-01-05T14:15Z\n")
    with pytest.raises(ValueError, match="out of order at line 3"):
        read_news(path)


def test_depth_states(tmp_path):
    path = tmp_path / "bars.csv"
    path.write_text(
        "timestamp,es,nq,zn,bid_size,ask_size\n2026-06-02T14:00Z,10,20,30,,\n2026-06-02T14:05Z,10,20,30,5,5\n"
    )
    missing, balanced = read_bars(path)
    assert missing.queue is None
    assert balanced.queue == 0


def test_spreadsheet_export(tmp_path):
    path = tmp_path / "sheet.csv"
    path.write_bytes(
        b'\xef\xbb\xbf"zn","timestamp","nq","es"\r\n"101.5","2026-01-05T10:05-05:00","20","10"\r\n'
    )
    assert read_bars(path) == [Bar(datetime(2026, 1, 5, 15, 5, tzinfo=UTC), 10, 20, 101.5)]


@pytest.mark.parametrize("row", ["2026-04-06T14:00Z,10,20", "2026-04-06T14:00Z,10,20,30,40"])
def test_row_width(tmp_path, row):
    path = tmp_path / "bars.csv"
    path.write_text("timestamp,es,nq,zn\n" + row + "\n")
    with pytest.raises(ValueError, match="column count at line 2"):
        read_bars(path)


@pytest.fixture
def book(tmp_path):
    close = datetime(2026, 6, 2, 14, 5, tzinfo=UTC)
    path = tmp_path / "quotes.csv"

    def collect(*rows):
        path.write_text(
            "timestamp,bid,ask,bid_size,ask_size\n" + "".join(f"2026-06-02T{r}\n" for r in rows)
        )
        return add_quotes([Bar(close, 10, 20, 30), Bar(close + STEP, 10, 20, 30)], path)

    return collect


@pytest.mark.parametrize("ask", [99, 100])
def test_locked_quote(book, ask):
    with pytest.raises(ValueError, match="bid < ask"):
        book(f"14:02Z,100,{ask},7,4")


def test_right_closed_interval(book):
    first, second = book("14:00Z,100,101,4,5", "14:05Z,100,101,8,5", "14:10Z,100,101,8,7")
    assert (first.ofi, second.ofi) == (4, -2)
    assert first.ask_size == 5
    assert second.ask_size == 7


@pytest.mark.parametrize(("anchor", "expected"), [("13:54:59", None), ("13:55:00", 3)])
def test_flow_anchor(book, anchor, expected):
    first, _ = book(f"{anchor}Z,100,101,5,5", "14:04Z,100,101,8,5")
    assert first.ofi == expected
    assert first.queue == pytest.approx(3 / 13)


def test_same_instant(book):
    first, _ = book("14:00Z,100,101,8,5", "14:01Z,100,101,10,5", "14:01Z,100,101,12,4")
    assert first.ofi == 5
    assert first.queue == 0.5


def test_unanchored(book):
    first, second = book("14:03Z,100,101,8,2", "14:08Z,100,101,10,2")
    assert first.queue == pytest.approx(0.6)
    assert first.ofi is None
    assert second.ofi == 2


@pytest.mark.parametrize(
    ("start", "stop"),
    [("2020-01-02", "2020-01-02"), ("2020-01-03", "2020-01-01"), ("9999-01-01", "9999-01-02")],
)
def test_invalid_window(monkeypatch, start, stop):
    monkeypatch.setitem(sys.modules, "yfinance", SimpleNamespace())
    with pytest.raises(ValueError, match="exclusive end"):
        fetch_bars(start, stop)


def test_provider_failure(monkeypatch):
    def fail(symbol):
        raise TimeoutError("provider unavailable")

    monkeypatch.setitem(sys.modules, "yfinance", SimpleNamespace(Ticker=fail))
    with pytest.raises(ValueError, match="ES=F: provider unavailable"):
        fetch_bars("2024-01-02", "2024-01-03")
