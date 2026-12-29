"""Variance risk premium study: sell one-month S&P 500 variance at the VIX, with costs.

The design is fixed in ``research/vrp/PREREGISTRATION.md``; the constants below restate it. Run it
with ``python -m volsurface.vrp {fetch-dev,fetch,dev,final}``.

Timing: the signal uses closes up to day ``t``; the trade is struck at the close of ``t + 1`` and
earns the squared returns of the ``HOLD`` days after that. Profits are in vol points per unit of
vega notional.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

import numpy as np
from numpy.typing import NDArray

HOLD = 21  # trading days in a trade
CYCLE = HOLD + 1  # the expiry day is the next signal day
YEAR = 252
COSTS = (0.0, 1.0, 2.0)  # vol points per trade: zero, expected, double
EXPECTED_COST = 1.0
BLOCK, RESAMPLES, SEED = 3, 10_000, 0
DEV_END = date(2018, 12, 31)
FINAL_START, FINAL_END = date(2019, 1, 1), date(2026, 12, 24)
FETCH_START = date(1999, 1, 1)

VIX_MIRROR = "https://raw.githubusercontent.com/datasets/finance-vix/main/data/vix-daily.csv"
PREREGISTRATION = Path("research/vrp/PREREGISTRATION.md")


@dataclass(frozen=True)
class Prices:
    """Daily closes on common dates, oldest first. ``vix`` is in vol points."""

    dates: tuple[date, ...]
    index: NDArray
    vix: NDArray

    def __post_init__(self) -> None:
        n = len(self.dates)
        if n != self.index.size or n != self.vix.size:
            raise ValueError("dates, index and vix must have the same length")
        if any(b <= a for a, b in zip(self.dates, self.dates[1:], strict=False)):
            raise ValueError("dates must be strictly increasing")
        for name, x in (("index", self.index), ("vix", self.vix)):
            if not (np.all(np.isfinite(x)) and np.all(x > 0)):
                raise ValueError(f"{name} must be finite and positive")


@dataclass(frozen=True)
class Trades:
    """One entry per cycle. ``gross`` is the profit before costs."""

    entry: tuple[date, ...]
    expiry: tuple[date, ...]
    strike: NDArray
    realized: NDArray
    gross: NDArray
    filter_on: NDArray
    index_return: NDArray

    def always(self, cost: float) -> NDArray:
        return self.gross - cost

    def filtered(self, cost: float) -> NDArray:
        return np.where(self.filter_on, self.gross - cost, 0.0)


def realized_vol(returns: NDArray) -> float:
    """Annualized zero-mean realized vol of daily log returns, in vol points."""
    return 100.0 * math.sqrt(YEAR * float(np.mean(np.square(returns))))


def build_trades(
    p: Prices, first_entry: date = date.min, last_expiry: date = date.max, offset: int = 0
) -> Trades:
    """Non-overlapping trades entered from ``first_entry`` and expired by ``last_expiry``."""
    r = np.diff(np.log(p.index))  # r[i] is the return from day i to day i + 1
    start = next((i for i, d in enumerate(p.dates) if d >= first_entry), len(p.dates))
    signal = max(HOLD, start - 1) + offset  # HOLD past returns are needed for the filter
    rows = []
    while signal + 1 + HOLD < len(p.dates) and p.dates[signal + 1 + HOLD] <= last_expiry:
        entry = signal + 1
        expiry = entry + HOLD
        strike, rv = float(p.vix[entry]), realized_vol(r[entry:expiry])
        rows.append(
            (
                p.dates[entry],
                p.dates[expiry],
                strike,
                rv,
                (strike**2 - rv**2) / (2.0 * strike),
                p.vix[signal] > realized_vol(r[signal - HOLD : signal]),
                p.index[expiry] / p.index[entry] - 1.0,
            )
        )
        signal = expiry
    if not rows:
        raise ValueError("no complete trade fits in the requested period")
    e, x, k, rv, g, f, b = zip(*rows, strict=True)
    return Trades(e, x, np.array(k), np.array(rv), np.array(g), np.array(f), np.array(b))


def sharpe(x: NDArray, axis: int = -1) -> NDArray:
    """Annualized Sharpe ratio of per-cycle profits (no risk-free adjustment)."""
    sd = np.std(x, axis=axis, ddof=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.mean(x, axis=axis) / sd * math.sqrt(YEAR / CYCLE)


def bootstrap_index(n: int) -> NDArray:
    """Circular block-bootstrap row numbers, shape ``(RESAMPLES, n)``."""
    rng = np.random.default_rng(SEED)
    starts = rng.integers(0, n, size=(RESAMPLES, math.ceil(n / BLOCK)))
    return ((starts[:, :, None] + np.arange(BLOCK)) % n).reshape(RESAMPLES, -1)[:, :n]


def _interval(x: NDArray) -> list[float]:
    return [float(v) for v in np.percentile(x, [2.5, 97.5])]


def summarize(x: NDArray, idx: NDArray) -> dict:
    """Mean and Sharpe with 95% intervals, plus the tail of the profit series."""
    boot = x[idx]
    path = np.concatenate([[0.0], np.cumsum(x)])
    return {
        "mean": float(np.mean(x)),
        "mean_ci95": _interval(boot.mean(axis=1)),
        "sharpe": float(sharpe(x)),
        "sharpe_ci95": _interval(sharpe(boot)),
        "win_share": float(np.mean(x > 0)),
        "worst": float(np.min(x)),
        "max_drawdown": float(np.max(np.maximum.accumulate(path) - path)),
    }


def study(p: Prices, first_entry: date, last_expiry: date) -> dict:
    """Every number the pre-registration asks for, for one period."""
    t = build_trades(p, first_entry, last_expiry)
    idx = bootstrap_index(len(t.entry))
    worst = int(np.argmin(t.gross))
    diff = t.filtered(EXPECTED_COST) - t.always(EXPECTED_COST)
    a = {f"{c:g}": summarize(t.always(c), idx) for c in COSTS}
    b = {f"{c:g}": summarize(t.filtered(c), idx) for c in COSTS}
    diff_ci = _interval(diff[idx].mean(axis=1))
    offsets = [
        float(build_trades(p, first_entry, last_expiry, k).always(EXPECTED_COST).mean())
        for k in range(CYCLE)
    ]
    return {
        "trades": len(t.entry),
        "first_entry": t.entry[0].isoformat(),
        "last_expiry": t.expiry[-1].isoformat(),
        "mean_strike": float(t.strike.mean()),
        "mean_realized": float(t.realized.mean()),
        "share_implied_above_realized": float(np.mean(t.strike > t.realized)),
        "rules_tested": 2,
        "always_short": a,
        "filtered": b,
        "filtered_trades": int(t.filter_on.sum()),
        "filtered_minus_always": {"mean": float(diff.mean()), "mean_ci95": diff_ci},
        "buy_and_hold": {
            "mean_pct": float(100 * t.index_return.mean()),
            "sharpe": float(sharpe(t.index_return)),
            "sharpe_ci95": _interval(sharpe(t.index_return[idx])),
        },
        "start_day_range": [min(offsets), max(offsets)],
        "worst_trade": {
            "entry": t.entry[worst].isoformat(),
            "expiry": t.expiry[worst].isoformat(),
            "strike": float(t.strike[worst]),
            "realized": float(t.realized[worst]),
        },
        "always_short_passes": a[f"{EXPECTED_COST:g}"]["mean_ci95"][0] > 0,
        "filtered_passes": diff_ci[0] > 0,
    }


# --- data -------------------------------------------------------------------------------------


def merge(index: dict[date, float], vix: dict[date, float]) -> tuple[Prices, int]:
    """Join on common dates; also return how many index days had no VIX close.

    Dropping a day merges two returns into one, so more than 0.5% missing is an error.
    """
    common = sorted(index.keys() & vix.keys())
    missing = len(index) - len(common)
    if not common or missing > 0.005 * len(index):
        raise ValueError(f"{missing} of {len(index)} index days have no VIX close")
    prices = Prices(
        tuple(common), np.array([index[d] for d in common]), np.array([vix[d] for d in common])
    )
    return prices, missing


def write_prices(p: Prices, path: Path) -> str:
    """Write a CSV with fixed rounding (so the checksum is stable) and return its SHA-256."""
    lines = ["date,index,vix"]
    rows = zip(p.dates, p.index, p.vix, strict=True)
    lines += [f"{d.isoformat()},{i:.4f},{v:.4f}" for d, i, v in rows]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(("\n".join(lines) + "\n").encode())
    return sha256(path)


def read_prices(path: Path) -> Prices:
    with path.open(newline="") as fh:
        rows = list(csv.DictReader(fh))
    return Prices(
        tuple(date.fromisoformat(r["date"]) for r in rows),
        np.array([float(r["index"]) for r in rows]),
        np.array([float(r["vix"]) for r in rows]),
    )


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch_dev() -> tuple[Prices, int]:
    """Development data. The VIX mirror runs to today; later rows are dropped on reading."""
    from urllib.request import urlopen

    from arch.data import sp500

    close = sp500.load()["Close"]
    index = {d.date(): float(v) for d, v in close.items() if d.date() <= DEV_END}
    with urlopen(VIX_MIRROR, timeout=60) as fh:
        rows = csv.DictReader(fh.read().decode().splitlines())
        vix = {
            d: float(r["CLOSE"]) for r in rows if (d := date.fromisoformat(r["DATE"])) <= DEV_END
        }
    return merge(index, vix)


def fetch_yahoo(ticker_factory=None) -> tuple[Prices, int]:
    """``^GSPC`` and ``^VIX`` closes from Yahoo Finance (personal use only)."""
    if ticker_factory is None:
        import yfinance

        ticker_factory = yfinance.Ticker
    out = []
    for symbol in ("^GSPC", "^VIX"):
        frame = ticker_factory(symbol).history(
            start=FETCH_START.isoformat(),
            end=(FINAL_END + timedelta(days=1)).isoformat(),  # Yahoo's end is exclusive
            auto_adjust=False,
        )
        close = {d.date(): float(v) for d, v in frame["Close"].items() if math.isfinite(v)}
        if not close or max(close) != FINAL_END:
            last = max(close) if close else "nothing"
            raise ValueError(f"{symbol}: expected closes up to {FINAL_END}, got {last}")
        out.append(close)
    return merge(*out)


# --- command line -----------------------------------------------------------------------------


def _save(obj: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2) + "\n")


def _print(name: str, s: dict) -> None:
    print(f"{name}: {s['trades']} trades, {s['first_entry']} to {s['last_expiry']}")
    print(f"mean implied {s['mean_strike']:.2f}, mean realized {s['mean_realized']:.2f}")
    print("rule      cost   mean  [95% CI]          Sharpe [95% CI]        win   worst")
    for rule, key in (("always", "always_short"), ("filtered", "filtered")):
        for cost, r in s[key].items():
            lo, hi = r["mean_ci95"]
            slo, shi = r["sharpe_ci95"]
            print(
                f"{rule:9} {cost:>4} {r['mean']:6.2f}  [{lo:6.2f}, {hi:5.2f}]  "
                f"{r['sharpe']:6.2f}  [{slo:5.2f}, {shi:5.2f}]  {r['win_share']:4.0%} "
                f"{r['worst']:7.1f}"
            )
    print(f"always short passes: {s['always_short_passes']}")
    print(f"filtered passes:     {s['filtered_passes']}")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m volsurface.vrp", description=__doc__)
    ap.add_argument("command", choices=("fetch-dev", "fetch", "dev", "final"))
    ap.add_argument("--data-dir", type=Path, default=Path("data"), help="git-ignored prices")
    ap.add_argument("--out-dir", type=Path, default=Path("research/vrp"), help="results")
    args = ap.parse_args(argv)
    period = "dev" if args.command in ("fetch-dev", "dev") else "final"
    prices_path = args.data_dir / f"vrp-{period}.csv"
    manifest_path = args.out_dir / f"manifest-{period}.json"
    result_path = args.out_dir / f"results-{period}.json"
    try:
        if args.command.startswith("fetch"):
            prices, missing = fetch_dev() if period == "dev" else fetch_yahoo()
            manifest = {
                "source": f"arch sp500 + {VIX_MIRROR}" if period == "dev" else "Yahoo ^GSPC, ^VIX",
                "first_date": prices.dates[0].isoformat(),
                "last_date": prices.dates[-1].isoformat(),
                "rows": len(prices.dates),
                "index_days_without_vix": missing,
                "sha256": write_prices(prices, prices_path),
            }
            _save(manifest, manifest_path)
            print(json.dumps(manifest, indent=2))
            return 0
        if period == "final" and result_path.exists():
            raise ValueError(f"{result_path} exists: the final test is run once")
        if sha256(prices_path) != json.loads(manifest_path.read_text())["sha256"]:
            raise ValueError(f"{prices_path} does not match the checksum in {manifest_path}")
        prices = read_prices(prices_path)
        window = (date.min, DEV_END) if period == "dev" else (FINAL_START, FINAL_END)
        result = study(prices, *window)
        if period == "final":
            result["preregistration_sha256"] = sha256(PREREGISTRATION)
        _save(result, result_path)
        _print(period, result)
        return 0
    except ImportError as exc:
        print(f'error: {exc}; run pip install -e ".[research]"', file=sys.stderr)
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
    return 3


if __name__ == "__main__":
    raise SystemExit(main())
