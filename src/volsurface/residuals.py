"""Walk-forward, contemporaneous NQ return estimates and separate five-minute outcomes."""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass
from datetime import datetime

import numpy as np

from .futures import STEP, Bar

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


def _fit(x, y):
    coeff, _, rank, _ = np.linalg.lstsq(x, y, rcond=None)
    return coeff if rank == x.shape[1] else None


def analyze(bars: list[Bar], news: list[datetime] | None) -> list[Estimate | None]:
    """Every fit excludes the current return. Error histories exclude the current error.

    Carry training observations across sessions but only use adjacent five-minute
    returns. Missing or singular depth data never silently becomes a zero imbalance.
    """
    for i, bar in enumerate(bars):
        t = bar.time
        if t.utcoffset() is None or t.minute % 5 or t.second or t.microsecond:
            raise ValueError("expected timezone-aware five-minute closes")
        if i and t <= bars[i - 1].time:
            raise ValueError("close timestamps must be strictly increasing")
        if not all(math.isfinite(p) and p > 0 for p in (bar.es, bar.nq, bar.zn)):
            raise ValueError("prices must be positive and finite")
        if (bar.bid_size, bar.ask_size) != (None, None) and not all(
            v is not None and math.isfinite(v) and v > 0 for v in (bar.bid_size, bar.ask_size)
        ):
            raise ValueError("supply positive, finite bid and ask sizes together")

    out: list[Estimate | None] = [None] * len(bars)
    # News arrives as an ex-ante schedule. None is distinct from a supplied empty calendar.
    blocked = {t + k * STEP for t in (news or []) for k in range(-1, 4)}
    if any(t.utcoffset() is None or t.minute % 5 or t.second or t.microsecond for t in news or []):
        raise ValueError("schedule events must be timezone-aware and on five-minute boundaries")
    indices = [i for i in range(1, len(bars)) if bars[i].time - bars[i - 1].time == STEP]
    if len(indices) <= FIT:
        return out
    levels = np.array([(b.es, b.nq, b.zn) for b in bars])
    es, nq, zn = (BP * np.diff(levels, axis=0) / levels[:-1])[np.array(indices) - 1].T
    x = np.column_stack((np.ones(len(indices)), es, zn, [bars[i].queue for i in indices])).astype(
        float
    )
    errors: deque[tuple[float, float | None]] = deque(maxlen=HISTORY)
    for j in range(FIT, len(indices)):
        i = indices[j]
        b = bars[i]
        train = slice(j - FIT, j)
        beta = _fit(x[train, :3], nq[train])
        if beta is None:
            continue
        expected = float(x[j, :3] @ beta)
        gap = float(nq[j] - expected)
        fair = bars[i - 1].nq * (1 + expected / BP)
        depth_error = None
        if np.isfinite(x[j - FIT : j + 1, 3]).all():
            augmented = _fit(x[train], nq[train])
            if augmented is not None:
                depth_error = float(nq[j] - x[j] @ augmented)

        rank = rmse = depth_rmse = area = None
        if len(errors) == HISTORY:
            past = np.array(errors, dtype=float)
            rank = float(100 * np.mean(np.abs(past[:, 0]) < abs(gap)))
            if np.isfinite(past[:, 1]).all():
                rmse, depth_rmse = map(float, np.sqrt(np.mean(past**2, axis=0)))
        if b.time - bars[i - PATH].time == PATH * STEP:
            area = levy_area(levels[i - PATH : i + 1, :2])
        out[i] = Estimate(
            fair,
            gap,
            rank,
            float(beta[1]),
            float(beta[2]),
            float(beta[1] * b.nq * NQ_POINT / (b.es * ES_POINT)),
            rmse,
            depth_rmse,
            area,
            b.time in blocked if news is not None else None,
        )
        errors.append((gap, depth_error))
    return out


def outcome(prev: Bar, entry: Bar, end: Bar, model: Estimate) -> dict:
    """One-bar markout at closing prices. Freeze the factor exposures at the signal."""
    if end.time - entry.time != STEP:
        return {}
    side = -int(np.sign(model.gap))
    dn = end.nq - entry.nq
    ds = end.es - entry.es
    dz = end.zn - entry.zn
    factor_move = entry.nq * (model.beta_es * ds / entry.es + model.beta_zn * dz / entry.zn)
    return {
        "remaining": model.gap + BP * (dn - factor_move) / prev.nq,
        "nq_pnl": side * NQ_POINT * dn,
        "es_unit": -side * ES_POINT * ds,
        "contracts": math.floor(abs(model.hedge) + 0.5) * int(np.sign(model.hedge)) if side else 0,
    }
