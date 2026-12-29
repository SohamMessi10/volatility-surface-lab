"""Local market input contracts. All observations in this file are synthetic."""

from datetime import UTC

import pytest

from volsurface.futures import STEP, read_bars, read_news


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
