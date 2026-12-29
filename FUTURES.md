# VolLens · Statistical arbitrage

Open [VolLens](docs/vollens.html#stat-arb) to switch between **Volatility surface**,
**Statistical arbitrage** and **[NQ range](docs/vollens.html#range)**. Switching pauses the replay and keeps each section's controls
in place. The [original options explorer](docs/index.html) and `vsl` commands are unchanged.
The original 3D view still loads Three.js from its CDN.

The [statistical arbitrage section](docs/residuals.html) also works on its own offline.
For an existing checkout, copy only the two new pages `docs/vollens.html` and
`docs/residuals.html` alongside the existing `docs/index.html` to use local CSV inputs.
Use `docs/vollens.html#stat-arb` to open directly on this section. The original homepage
remains a separate entry point.

The research question is whether NQ tends to revert after an unusually large departure
from the level explained by ES and 10-year Treasury note futures (ZN). A second, separate
question is whether an ES hedge reduces risk or improves net returns. The options lab's
butterfly and calendar checks remain independent of this analysis.

## Research views

| View | Scope |
| --- | --- |
| NQ range | Daily NQ forecasts, calibrated bands, range history, lag correlations and a single-leg sizing scenario. Export includes forecasts and completed outcomes through the selected close. |
| Replay | One ranked close, the preceding 663 residuals, book checks and the two legs over the next five minutes. Changing ES size affects only this close. Compare rebases all three price series to the first visible close. |
| Analytics | All measurable next-close outcomes at the model hedge, including a 15-minute breakdown by signal time. The full filter needs queue history and known news coverage. |
| Backtest | One position at a time, with a choice of dates, signal rules, entry, hedge and holding period. Net P&L and drawdown compare matched trades. Each point links to its signal. |
| Signal log | Ranked observations, including those without a following close. Filters include date, time, cutoff, checks and bookmarks. |

The threshold, per-side fee and slippage per fill apply across views. Backtest exports
completed trades with their settings, signal, entry and exit times, signed quantities,
costs, the NQ-only benchmark and the equity path. Exports from Replay, Analytics and Signal log
contain all ranked closes with next-bar outcomes at the model hedge. Keep all outcome
fields out of training. Bookmarks on built-in sources stay local to the browser.
CSV imports and their bookmarks live only in the current tab.

The optional test fixture (`--simulate`) uses seed 136 and two specified moves. At 14:20 Eastern, NQ is 11.51
points below its estimate, a larger absolute gap than 617 of 663 previous gaps. The
long NQ loses $360 and two short ES gain $625. Net P&L is $220 after $45 of assumed
costs. The simulation includes a relationship between the queue and contemporaneous
noise by construction. It illustrates the arithmetic and cannot validate a trading edge.
