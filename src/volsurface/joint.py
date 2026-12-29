"""Fit all expiries together: set stale quotes aside and keep the slices from crossing.

Independent SVI fits (:func:`volsurface.svi.fit_svi_surface`) match each expiry's quotes but say
nothing about the wings beyond them. On real chains two things go wrong. A few stale quotes pull a
slice several vol points away from the rest, and a wing with few quotes can run to Lee's bound and
cross the next expiry, which is calendar arbitrage.

Here each expiry is first cleaned: quotes far from a robust fit are dropped and counted. Then all
the slices are fitted in one least-squares problem, penalized where total variance does not grow
enough with maturity (calendar) or where Durrleman's g is not positive (butterfly), on a grid of k
wider than the quotes. So a wing quoted at one expiry also shapes its neighbours that have no quotes
there. The penalties are soft: run ``vsl check`` on the result.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from typing import Any

import numpy as np
from numpy.typing import ArrayLike, NDArray
from scipy.optimize import least_squares

from .arbitrage import durrleman_g
from .svi import (
    _RHO_MAX,
    _SIGMA_MAX,
    _SIGMA_MIN,
    SliceFit,
    SVIParams,
    _model_w,
    _params_from_x,
    fit_svi_slice,
    svi_implied_vol,
)

__all__ = ["drop_outliers", "fit_svi_joint"]

OUTLIER_MADS = 6.0  # robust standard deviations from the fit
OUTLIER_FLOOR = 0.75  # vol points; never drop a quote closer than this
MAX_DROPPED = 0.1  # give up rather than drop a larger share of an expiry
GRID = np.linspace(-3.0, 1.5, 181)  # k where the slices must not cross
FORWARD_SHARE = 0.05  # least forward variance, as a share of the average variance
PENALTY = 1.0  # weight of the penalties against errors in vol (0.01 is one vol point)
G_MARGIN = 0.01


def _x_from_params(p: SVIParams) -> NDArray[np.float64]:
    c = p.a + p.b * p.sigma * math.sqrt(1.0 - p.rho**2)
    return np.array([max(c, 0.0), p.b * (1.0 + abs(p.rho)) / 2.0, p.rho, p.m, p.sigma])


def drop_outliers(k: ArrayLike, iv: ArrayLike, T: float) -> NDArray[np.bool_]:
    """Which quotes to keep. Raises ValueError if too many disagree with a smooth smile."""
    k, iv = np.asarray(k, dtype=float), np.asarray(iv, dtype=float)
    keep = np.ones(k.size, dtype=bool)
    # Leave the worst quotes out a few at a time: a stale quote also bends the fit it is judged by.
    for _ in range(20):
        params = fit_svi_slice(k[keep], iv[keep], T).params
        error = 100.0 * (svi_implied_vol(k, T, params) - iv)
        inside = error[keep]
        spread = 1.4826 * float(np.median(np.abs(inside - np.median(inside))))
        limit = max(OUTLIER_FLOOR, OUTLIER_MADS * spread)
        far = np.abs(error) * keep > limit
        if not far.any():
            break
        worst = np.argsort(np.abs(error) * keep)[::-1][: max(1, int(far.sum()) // 2)]
        keep[worst] = False
        if keep.sum() < 5 or np.mean(~keep) > MAX_DROPPED:
            raise ValueError(f"T = {T:g}: more than {MAX_DROPPED:.0%} of the quotes are outliers")
    return keep


def _starts(k: NDArray, iv: NDArray, T: float) -> list[NDArray]:
    scale = math.sqrt(T)
    c0 = float((iv**2 * T).min())
    generic = [np.array([c0, 0.1 * scale, rho, 0.0, 0.3 * scale]) for rho in (-0.7, 0.0)]
    return [_x_from_params(fit_svi_slice(k, iv, T).params), *generic]


def fit_svi_joint(
    slices: Iterable[tuple[float, ArrayLike, ArrayLike]],
) -> tuple[list[SliceFit], list[int]]:
    """Fit ``(T, k, iv)`` slices together. Returns the fits by expiry and the quotes dropped."""
    data, dropped = [], []
    for T, k, iv in sorted(slices, key=lambda s: float(s[0])):
        k, iv = np.asarray(k, dtype=float), np.asarray(iv, dtype=float)
        keep = drop_outliers(k, iv, float(T))
        data.append((float(T), k[keep], iv[keep]))
        dropped.append(int((~keep).sum()))
    if not data:
        raise ValueError("no slices to fit")
    n = len(data)

    def resid(x: NDArray) -> NDArray:
        xs = x.reshape(n, 5)
        quotes, limits = [], []
        previous = None
        for (T, k, iv), one in zip(data, xs, strict=True):
            # Error in vol, to first order; each expiry counts the same however many quotes it has.
            quotes.append((_model_w(one, k) - iv**2 * T) / (2.0 * iv * T) / math.sqrt(k.size))
            w = np.maximum(_model_w(one, GRID), 1e-12)
            with np.errstate(over="ignore"):
                g = durrleman_g(GRID, _params_from_x(one))
            limits.append(np.clip(G_MARGIN - g, 0.0, 10.0))
            if previous is not None:
                T0, w0 = previous
                floor = w0 * (1.0 + FORWARD_SHARE * (T / T0 - 1.0))
                limits.append(np.clip(floor / w - 1.0, 0.0, 10.0))
            previous = T, w
        return np.concatenate([*quotes, PENALTY / math.sqrt(GRID.size) * np.concatenate(limits)])

    lower = np.concatenate([[0.0, 0.0, -_RHO_MAX, k.min() - 1.0, _SIGMA_MIN] for _, k, _ in data])
    upper = np.concatenate([[np.inf, 1.0, _RHO_MAX, k.max() + 1.0, _SIGMA_MAX] for _, k, _ in data])
    best: Any = None
    for start in zip(*(_starts(k, iv, T) for T, k, iv in data), strict=True):
        x0 = np.concatenate(start)
        x0 = np.clip(x0, lower + 1e-9, np.where(np.isfinite(upper), upper - 1e-9, x0 + 1.0))
        res = least_squares(resid, x0, bounds=(lower, upper), x_scale="jac", max_nfev=2000)
        if best is None or res.cost < best.cost:
            best = res

    fits = []
    for (T, k, iv), one in zip(data, best.x.reshape(n, 5), strict=True):
        params = _params_from_x(one)
        error = 100.0 * (svi_implied_vol(k, T, params) - iv)
        fits.append(
            SliceFit(
                T=T,
                params=params,
                n_points=int(k.size),
                k_min=float(k.min()),
                k_max=float(k.max()),
                rmse_vol_points=float(np.sqrt(np.mean(error**2))),
                max_abs_vol_points=float(np.max(np.abs(error))),
                cost=float(best.cost),
                success=bool(best.success),
                message=str(best.message),
            )
        )
    return fits, dropped
