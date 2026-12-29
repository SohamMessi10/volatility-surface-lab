"""Walk-forward, contemporaneous NQ return estimates and separate five-minute outcomes."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

FIT = 120
HISTORY = 663
PATH = 12
BP = 10_000
NQ_POINT = 20
ES_POINT = 50


@dataclass(frozen=True)
class Estimate:
    fair: float
    gap: float
    rank: float | None
    beta_es: float
    beta_zn: float
    hedge: float
    rmse: float | None
    depth_rmse: float | None
    area: float | None
    news: bool | None


def levy_area(prices: np.ndarray) -> float:
    """Signed area of the piecewise-linear cumulative ES, NQ log path, in bp²."""
    x, y = (BP * np.log(prices / prices[0])).T
    return float(np.sum(x[:-1] * y[1:] - y[:-1] * x[1:]) / 2)
