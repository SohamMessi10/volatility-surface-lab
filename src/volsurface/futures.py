"""Synchronized futures closes, optional NQ top-of-book messages, and a teaching tape."""

from __future__ import annotations

import csv
import math
from collections.abc import Iterator
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from datetime import time as wall_time
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

STEP = timedelta(minutes=5)
ET = ZoneInfo("America/New_York")


@dataclass(frozen=True)
class Bar:
    time: datetime
    es: float
    nq: float
    zn: float
    bid_size: float | None = None
    ask_size: float | None = None
    ofi: float | None = None

    @property
    def queue(self) -> float | None:
        if self.bid_size is None or self.ask_size is None:
            return None
        return (self.bid_size - self.ask_size) / (self.bid_size + self.ask_size)


@dataclass(frozen=True)
class Quote:
    time: datetime
    bid: float
    ask: float
    bid_size: float
    ask_size: float


def flow_change(old: Quote, new: Quote) -> float:
    """Cont, Kukanov & Stoikov best-quote event. At equal prices BOTH terms apply."""
    return (
        (new.bid_size if new.bid >= old.bid else 0)
        - (old.bid_size if new.bid <= old.bid else 0)
        - (new.ask_size if new.ask <= old.ask else 0)
        + (old.ask_size if new.ask >= old.ask else 0)
    )


def _rows(path: Path, columns: set[str]) -> Iterator[tuple[datetime, dict]]:
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        missing = (columns | {"timestamp"}) - set(reader.fieldnames or ())
        if missing:
            raise ValueError(f"{path}: missing columns {sorted(missing)}")
        prev = None
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"{path}: wrong column count at line {reader.line_num}")
            time = datetime.fromisoformat(row["timestamp"])
            if time.utcoffset() is None:
                raise ValueError(f"{path}: timestamps need a UTC offset or Z")
            time = time.astimezone(UTC)
            if prev and time < prev:
                raise ValueError(f"{path}: timestamps out of order at line {reader.line_num}")
            prev = time
            yield time, row


def _positive(value: str) -> float:
    x = float(value)
    if not math.isfinite(x) or x <= 0:
        raise ValueError(f"expected a positive finite price or size, got {value!r}")
    return x


def read_bars(path: Path) -> list[Bar]:
    bars = []
    for time, row in _rows(path, {"es", "nq", "zn"}):
        b, a = row.get("bid_size"), row.get("ask_size")
        if bool(b) != bool(a):
            raise ValueError("supply bid_size and ask_size together")
        bars.append(
            Bar(
                time,
                *(_positive(row[k]) for k in ("es", "nq", "zn")),
                _positive(b) if b else None,
                _positive(a) if a else None,
            )
        )
    return bars


def read_news(path: Path) -> list[datetime]:
    return [time for time, _ in _rows(path, set())]


def _quotes(path: Path) -> Iterator[Quote]:
    fields = ("bid", "ask", "bid_size", "ask_size")
    for time, row in _rows(path, set(fields)):
        q = Quote(time, *(_positive(row[k]) for k in fields))
        if q.bid >= q.ask:
            raise ValueError("NQ quotes must have bid < ask")
        yield q


def add_quotes(bars: list[Bar], path: Path) -> list[Bar]:
    """Aggregate ordered NQ events in (t-5m, t]. Never carry a stale snapshot across bars.

    Only report OFI with a preceding boundary quote no more than one bar old.
    Assumes a complete, sequenced feed inside the interval.
    """
    stream = _quotes(path)
    q = next(stream, None)
    old = None
    result = []
    for bar in bars:
        start = bar.time - STEP
        while q and q.time <= start:
            old, q = q, next(stream, None)
        anchored = old is not None and old.time >= start - STEP
        end = None
        flow = 0.0
        while q and q.time <= bar.time:
            if old is not None:
                flow += flow_change(old, q)
            end = old = q
            q = next(stream, None)
        result.append(
            replace(
                bar,
                bid_size=end.bid_size if end else None,
                ask_size=end.ask_size if end else None,
                ofi=flow if end and anchored else None,
            )
        )
    return result


def demo() -> tuple[list[Bar], list[datetime], int]:
    """Illustration. Seed and two moves selected to match the narrated case after rounding."""
    rng = np.random.default_rng(136)
    first = datetime(2026, 2, 2, 9, 30, tzinfo=ET)
    sessions = [first + timedelta(days=d) for d in range(25) if d % 7 < 5 and d != 14]
    times = [day + i * STEP for day in sessions for i in range(79)]
    focus = len(times) - 21  # 14:20 ET
    n = len(times)
    # Tick-rounded point moves. The simulated queue explains part of the current
    # noise, with no rule requiring it to revert on the next bar.
    bid = rng.integers(25, 141, n)
    ask = rng.integers(25, 141, n)
    bid[focus], ask[focus] = 96, 104
    es = rng.normal(0, 2.8, n).round(2)
    es = np.rint(es * 4) / 4
    zn = rng.integers(-2, 3, n) / 64
    nq = 4.725 * es - 60 * zn + 10 * (bid - ask) / (bid + ask) + rng.normal(0, 5.45, n)
    nq = np.rint(nq * 4) / 4
    es[focus : focus + 2] = [2.5, -6.25]
    nq[focus : focus + 2] = [0.25, -18]
    zn[focus : focus + 2] = 0

    def prices(changes, anchor):
        levels = np.cumsum(changes)
        return levels + (anchor - levels[focus])

    tape = [
        Bar(time.astimezone(UTC), float(s), float(nq_price), float(z), int(b), int(a))
        for time, s, nq_price, z, b, a in zip(
            times, prices(es, 6000), prices(nq, 23062.5), prices(zn, 110), bid, ask, strict=True
        )
    ]
    news = [(day + timedelta(minutes=30)).astimezone(UTC) for day in sessions[::3]]
    news.append((sessions[-1] + timedelta(minutes=270)).astimezone(UTC))
    return tape, news, focus


def fetch_bars(start: str, end: str) -> list[Bar]:
    """Yahoo front-month series, for personal research. Yahoo labels bars by open time."""
    try:
        import yfinance as yf
    except ImportError as e:
        raise ValueError("install volsurface[fetch] to use --yahoo") from e

    first, stop = date.fromisoformat(start), date.fromisoformat(end)
    if not first < stop <= datetime.now(ET).date():
        raise ValueError("choose a start before the exclusive end, no later than today")
    series = []
    for symbol in ("ES=F", "NQ=F", "ZN=F"):
        try:
            frame = yf.Ticker(symbol).history(
                start=start, end=end, interval="5m", auto_adjust=False, actions=False, timeout=15
            )
            closes = frame["Close"].dropna()
            if closes.empty:
                raise ValueError("empty series, check available intraday dates")
            if not closes.index.is_unique:
                raise ValueError("duplicate bars")
            by_time = {}
            for stamp, price in closes.items():
                t = stamp.to_pydatetime()
                if t.utcoffset() is None:
                    raise ValueError("expected timestamp with timezone")
                et = t.astimezone(ET)
                if first <= et.date() < stop and wall_time(9, 30) <= et.time() < wall_time(16):
                    by_time[t.astimezone(UTC) + STEP] = float(price)
            series.append(by_time)
        except Exception as e:  # Provider errors include rate limits and unsupported dates.
            raise ValueError(f"Yahoo Finance could not supply {symbol}: {e}") from e
    es, nq, zn = series
    times = sorted(es.keys() & nq.keys() & zn.keys())
    return [Bar(t, es[t], nq[t], zn[t]) for t in times]
