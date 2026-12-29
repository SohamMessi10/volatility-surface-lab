"""Regression tests for economic invariants of the residual model."""

from datetime import UTC, datetime

import pytest

from volsurface.futures import Bar
from volsurface.residuals import analyze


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
