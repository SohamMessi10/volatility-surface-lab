"""Build the VolLens statistical arbitrage section as a self-contained HTML file."""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

from .futures import add_quotes, demo, fetch_bars, read_bars, read_news
from .residuals import write_replay


def _build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m volsurface.stat_arb",
        description="Statistical arbitrage with five-minute ES, NQ and ZN futures.",
    )
    prices = p.add_mutually_exclusive_group()
    prices.add_argument("--empty", action="store_true", help="local imports only (default)")
    prices.add_argument("--simulate", action="store_true", help="explicit synthetic test fixture")
    p.add_argument("--daily", type=Path, help="daily NQ CSV for range forecasts")
    prices.add_argument("--bars", type=Path, help="CSV of aligned futures closes")
    prices.add_argument(
        "--yahoo",
        nargs=2,
        metavar=("START", "END"),
        help="personal-use 5m futures from Yahoo, YYYY-MM-DD to exclusive END, needs [fetch]",
    )
    p.add_argument("--quotes", type=Path, help="ordered NQ best-quote messages CSV")
    p.add_argument("--news", type=Path, help="scheduled event timestamps CSV")
    p.add_argument(
        "-o",
        "--output",
        help="offline replay (out/residuals.html or data/residuals.html for external data)",
    )
    p.add_argument(
        "--include-demo",
        action="store_true",
        help="also embed a switchable simulation with external data",
    )
    p.add_argument("--link-options", action="store_true", help="link to the adjacent index.html")
    return p


def main(argv: list[str] | None = None) -> int:
    """Return 0 on success or 3 on input errors. Argument errors exit with 2."""
    parser = _build_parser()
    args = parser.parse_args(argv)
    path = Path(
        args.output or ("data/residuals.html" if args.yahoo or args.bars else "out/residuals.html")
    )
    try:
        if args.daily and args.daily.resolve() == path.resolve():
            raise ValueError("output must differ from daily CSV")
        daily = args.daily.read_text(encoding="utf-8-sig") if args.daily else None
        if args.simulate and args.daily:
            raise ValueError("daily market data cannot be paired with the simulation")
        if not (args.bars or args.yahoo or args.simulate):
            if args.quotes or args.news or args.include_demo:
                raise ValueError("empty mode accepts no quote, calendar or simulation inputs")
            write_replay(path, [], None, source="empty", linked=args.link_options, daily_csv=daily)
            print(f"wrote {path} (local imports only)")
            return 0
        if args.bars or args.yahoo:
            if any(
                p and p.resolve() == path.resolve() for p in (args.bars, args.quotes, args.news)
            ):
                raise ValueError("output must differ from the input files")
            bars = read_bars(args.bars) if args.bars else fetch_bars(*args.yahoo)
            if args.quotes:
                bars = add_quotes(bars, args.quotes)
            news = read_news(args.news) if args.news else None
            source = "CSV" if args.bars else "Yahoo Finance"
            focus = None
        else:
            if args.news or args.quotes:
                raise ValueError("--news and --quotes require --bars or --yahoo")
            bars, news, focus = demo()
            source = "simulated"
        write_replay(
            path,
            bars,
            news,
            focus=focus,
            source=source,
            linked=args.link_options,
            include_demo=args.include_demo,
            daily_csv=daily,
        )
    except (ValueError, OSError, OverflowError, csv.Error) as e:
        print(f"{parser.prog}: error: cannot build residual replay: {e}", file=sys.stderr)
        return 3
    if args.yahoo:
        print("Yahoo Finance front-month series for personal use only. Check contract rolls.")
    print(f"wrote {path} ({len(bars)} {source} closes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
