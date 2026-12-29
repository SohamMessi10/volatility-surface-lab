"""Save one end-of-day option-chain snapshot per trading day.

Yahoo serves current chains only, so a history exists only if it is saved day by day. Run
``python -m volsurface.snapshot`` after the close; ``scripts/install_snapshot_mac.sh`` schedules
it. It writes ``data/snapshots/SPY-YYYY-MM-DD.json`` (readable by ``vsl calibrate``) and a
``.meta.json`` with the time, the rate and each expiry's date and forward. ``data/`` is
git-ignored: Yahoo data is for personal use and is never committed.

It does nothing, with exit code 0, before 16:15 New York time, on days without trading, and when
the day is already saved, so running it more than once is harmless.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections.abc import Callable, Sequence
from datetime import datetime, time
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from .fetch import fetch_market_with_info

NEW_YORK = ZoneInfo("America/New_York")
OPTIONS_CLOSE = time(16, 15)  # SPY options trade until 16:15
TENORS = (14, 30, 60, 91, 182, 365)


def bill_rate(discount_yield: float, days: int = 91) -> float:
    """Continuously compounded rate from a T-bill discount yield (``0.0415`` for 4.15%)."""
    return -math.log(1.0 - discount_yield * days / 360.0) * 365.0 / days


def save_snapshot(
    symbol: str,
    out_dir: Path,
    *,
    now: datetime | None = None,
    ticker_factory: Callable[[str], Any] | None = None,
) -> tuple[Path | None, str]:
    """Save today's chain; return ``(path, message)``, with no path if there was nothing to do."""
    now = datetime.now(NEW_YORK) if now is None else now.astimezone(NEW_YORK)
    path = out_dir / f"{symbol}-{now.date().isoformat()}.json"
    if path.exists():
        return None, f"{path} already saved"
    if now.time() < OPTIONS_CLOSE:
        return None, f"it is {now:%H:%M} in New York; options trade until {OPTIONS_CLOSE:%H:%M}"
    if ticker_factory is None:
        import yfinance

        ticker_factory = yfinance.Ticker

    traded = list(ticker_factory(symbol).history(period="5d")["Close"].keys())
    if not traded or traded[-1].date() != now.date():
        return None, f"no {symbol} trading on {now.date()}"
    history = ticker_factory("^IRX").history(period="5d")["Close"]
    bills = [float(v) for _, v in history.items() if math.isfinite(v)]
    if not bills:
        raise ValueError("Yahoo returned no T-bill rate (^IRX)")
    rate = bill_rate(bills[-1] / 100.0)

    market, info = fetch_market_with_info(
        symbol,
        tenors=TENORS,
        rate=rate,
        now=now.replace(tzinfo=None),
        ticker_factory=ticker_factory,
    )
    meta = {
        "symbol": symbol,
        "saved_at": now.isoformat(timespec="seconds"),
        "rate": rate,
        "quotes": len(market.rows),
        "dropped": market.n_dropped,
        "expiries": {
            d: {k: None if isinstance(v, float) and math.isnan(v) else v for k, v in e.items()}
            for d, e in info.items()
        },
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    path.with_suffix(".meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    partial = path.with_suffix(".partial")
    market.to_json(partial)
    partial.replace(path)  # the dated file only ever appears complete
    return path, f"saved {len(market.rows)} quotes to {path}"


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m volsurface.snapshot")
    ap.add_argument("symbol", nargs="?", default="SPY")
    ap.add_argument("--out-dir", type=Path, default=Path("data/snapshots"))
    args = ap.parse_args(argv)
    stamp = f"{datetime.now():%Y-%m-%d %H:%M}"
    try:
        _, message = save_snapshot(args.symbol, args.out_dir)
    except Exception as exc:  # unattended job: log one line, let the next run retry
        print(f"{stamp} error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 3
    print(f"{stamp} {message}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
