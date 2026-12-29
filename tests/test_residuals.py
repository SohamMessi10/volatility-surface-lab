"""Futures research invariants. No test depends on Yahoo or external data."""

from datetime import UTC, datetime

import pytest

from volsurface.futures import Quote, flow_change


@pytest.mark.parametrize(("bid", "ask", "expected"), [(99, 101, 5), (100, 102, 24), (98, 100, -19)])
def test_ofi_accounts_for_price_changes_and_equal_prices(bid, ask, expected):
    t = datetime(2026, 1, 5, tzinfo=UTC)
    old = Quote(t, 99, 101, 10, 12)
    new = Quote(t, bid, ask, 12, 9)
    assert flow_change(old, new) == expected
