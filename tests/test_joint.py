"""Tests for the joint fit: stale quotes set aside, and no crossing slices."""

from __future__ import annotations

import json

import numpy as np
import pytest

from volsurface.arbitrage import check_surface
from volsurface.cli import main
from volsurface.joint import drop_outliers, fit_svi_joint
from volsurface.market import generate_market
from volsurface.svi import SVIParams, fit_svi_surface, svi_implied_vol

GRID = np.linspace(-3.0, 1.5, 4501)


def crossing_slices():
    """Two smiles that agree with the calendar condition where quoted but not beyond it.

    The early one is quoted far to the left; the late one only near the money, with a flat wing.
    """
    early = SVIParams(a=0.0020, b=0.105, rho=-0.60, m=0.02, sigma=0.12)
    late = SVIParams(a=0.0135, b=0.085, rho=-0.55, m=0.02, sigma=0.20)
    k0, k1 = np.linspace(-1.0, 0.15, 60), np.linspace(-0.3, 0.28, 60)
    return [
        (0.25, k0, svi_implied_vol(k0, 0.25, early)),
        (0.5, k1, svi_implied_vol(k1, 0.5, late)),
    ]


def test_joint_fit_removes_crossings_beyond_the_quotes():
    slices = crossing_slices()
    alone = check_surface(fit_svi_surface(slices), GRID)
    assert alone.calendar
    common = np.linspace(-0.3, 0.15, 451)  # quoted at both expiries
    assert check_surface(fit_svi_surface(slices), common).passed
    fits, dropped = fit_svi_joint(slices)
    assert check_surface(fits, GRID).passed
    assert dropped == [0, 0]
    assert max(f.rmse_vol_points for f in fits) < 0.3
    assert all(f.success for f in fits)


@pytest.mark.parametrize("seed", [0, 1, 2])
def test_only_the_stale_quotes_are_dropped(seed):
    rng = np.random.default_rng(seed)
    k = np.linspace(-0.4, 0.28, 180)
    p = SVIParams(a=0.004, b=0.12, rho=-0.6, m=0.03, sigma=0.15)
    clean = svi_implied_vol(k, 0.5, p) + rng.normal(0, 0.001, k.size)
    stale = rng.choice(k.size, 5, replace=False)
    iv = clean.copy()
    iv[stale] += rng.choice([-1, 1], 5) * rng.uniform(0.03, 0.06, 5)
    assert set(np.flatnonzero(~drop_outliers(k, iv, 0.5))) == set(stale)
    assert drop_outliers(k, clean, 0.5).all()


def test_a_chain_that_is_mostly_wrong_is_refused():
    k = np.linspace(-0.3, 0.3, 40)
    iv = np.full(40, 0.2)
    iv[::4] += 0.1
    with pytest.raises(ValueError, match="outliers"):
        drop_outliers(k, iv, 0.5)


def test_a_clean_market_fits_as_well_as_before():
    slices = generate_market().slices()
    fits, dropped = fit_svi_joint(slices)
    assert sum(dropped) == 0
    assert max(f.rmse_vol_points for f in fits) < 0.1
    assert [f.T for f in fits] == sorted(f.T for f in fits)


def test_command_line(tmp_path, capsys):
    market, fit = tmp_path / "market.json", tmp_path / "fit.json"
    assert main(["generate", "-o", str(market)]) == 0
    assert main(["calibrate", str(market), "-o", str(fit), "--joint"]) == 0
    assert "set aside" in capsys.readouterr().out
    blob = json.loads(fit.read_text())
    assert blob["method"] == "joint"
    assert blob["dropped"] == [0] * 6
    assert main(["check", str(fit)]) == 0
