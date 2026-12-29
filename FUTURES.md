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

## Connecting the daily and five-minute studies

The default build contains no market data. The optional private build includes historical
inputs. A local file can be loaded from **Import daily CSV**. Replacing one series changes
the linked analysis. Use the same NQ contract convention, Eastern dates and a consistent
trading window. Five-minute closes alone cannot establish true daily highs and lows.

Daily headers are `date,open,high,low,close,rv,vxn`. Dates are unique ascending YYYY-MM-DD.
The last two columns are optional. RV is a daily percentage, VXN an annualized percentage
known by the origin close. A blank predictor leaves the affected forecast unavailable.
The interactive importer supports 2–10,000 rows up to 4 MiB. To embed both inputs locally,

```bash
python -m volsurface.stat_arb --bars data/bars.csv --daily data/daily.csv -o data/research.html
```

The next eligible session’s high minus low is measured in index points. Forecasts do
not imply direction. Prior range and the 20-session mean are baselines. The AR model
uses the last log range divided in price terms by the previous close, i.e.
`log((high − low) / previous close)`. HAR uses the logs of the 1-, 5- and 22-session
arithmetic means of daily realized volatility. The extension adds log VXN. All three
regressions use a constant and the same log relative range response, fitted on 60–252
resolved examples. Exponentiation and multiplication by the available close give a
geometric central estimate. No smearing adjustment is made.

For each model the band uses empirical 10th and 90th percentiles of 40–126 earlier
walk-forward log errors. Only matched, calibrated target dates through the chosen close
enter the comparison. Mean absolute error, bias, coverage and band width are descriptive.
Lag plots use consecutive close-to-close log returns or daily realized volatilities.
Their squared correlations describe sample fit. Missing and shortened sessions may
separate adjacent retained records by more than one trading day.

The private capture used Yahoo Finance NQ=F hourly bars from 09:00 to 16:00 ET.
QQQ timestamps and volume check cash-market coverage. RV is 100 times the square
root of summed squared log returns from the initial open through the seven hourly
closes. The VXN input is the preceding trading day's close from Cboe. Generic futures
may roll. On 587 retained sessions from August 5, 2024 through December 23, 2026,
465 targets had all five calibrated forecasts. The HAR + VXN mean absolute error
was 130.49 points versus 164.55 for prior range. Its nominal 80% interval covered
77.85% of those outcomes. Comparing models on this sample does not validate a trading
strategy on new data.

**Replay and Backtest** look up the selected model by the exact target date. The
origin must be strictly earlier. Each day gets its own prior estimate, even when the
range chart is displaying a different close. Above mean compares the forecast with
the mean of the 20 observed ranges ending at its origin. The default retains unmatched
dates. Each filtered result excludes unmatched dates. The daily selector controls the
forecast display and its export. Backtest retains its own sample dates. Selecting a
regime row applies the corresponding filter. CSV exports include origin, model, limits
and baseline where available. Analytics decomposes the selected NQ return in basis
points into the two contemporaneous factor contributions, intercept and residual.
This measures attribution and cannot establish an APT price of risk.

**Position sizing** takes the risk budget, stop fraction and round-trip friction
from the user. Stop distance is rounded up to 0.25 points. The per-contract loss
scenario uses $20 per NQ point or $2 per MNQ point plus costs. Whole contracts are
rounded down, including zero. Actual losses can exceed the scenario. The calculator
does not size the ES hedge or change backtest results.

## Backtest design

- **Selection** uses the magnitude rank of a nonzero residual. The optional full filter
  requires all three checks and a known clear news window. Signal times use Eastern
  time. The opening window spans 09:30 up to, but excluding, 10:30.
- **Timing** defaults to entry at the next five-minute close. An optional signal-close
  assumption uses a price already observed in calculating the signal. Both are hypothetical
  fills. The trade direction and contract count are fixed when the signal occurs.
  One position reserves the book from signal through exit. The exit close can start a
  new decision. The report counts signals skipped during a pending or open trade and
  rejects incomplete price paths or paths that cross Eastern midnight.
- **Benchmark** uses the same NQ position, entry, exit and NQ costs as each completed
  trade. The paired difference is the ES leg after its own costs. The model, fixed
  two-contract hedge and NQ-only alternatives all leave ZN unhedged. Drawdown is
  measured at completed exits from a running peak starting at zero. Intratrade risk
  can be larger.
- **Hedge effectiveness** is `1 − Var(net hedged P&L) / Var(net NQ-only P&L)` using
  sample variances of matched dollar outcomes. Negative values indicate increased
  dispersion. The statistic needs at least two trades and positive benchmark variance.
- **Uncertainty** uses 2,000 deterministic bootstrap draws of whole active dates with
  replacement. Each draw divides the sum of paired net differences by the number of
  trades drawn. The interval shows the 2.5th and 97.5th percentiles and requires at least
  five active dates. This preserves dependence within a date. Few dates and dependence
  across days make the interval fragile.
- **Stability** can be inspected using a chronological split near 70% of ranked sessions
  or custom inclusive dates. Earlier observations still supply the rolling model and rank
  history. The sensitivity matrix recomputes the trade policy for each cutoff and holding
  period. Selecting a cell changes both settings. Reusing the later period for model
  selection compromises its value as an independent test.

## What happened on historical closes?

A separate Yahoo Finance run used 1,637 synchronized five-minute closes from October 27
through November 24, 2026. The sample uses ES=F, NQ=F and ZN=F between 09:30 and 16:00
Eastern. After fitting, building the reference history and requiring a valid next close,
821 observations remained from November 10–24. The first days supply the warm-up.
The Analytics table measures hypothetical one-bar changes starting at the signal close.

| Price criterion | Observations | Smaller absolute gap | Mean gross | Mean after assumed costs |
| --- | ---: | ---: | ---: | ---: |
| All eligible closes | 821 | 273 (33.3%) | −$11.93 | −$58.51 |
| Rank ≥ 90% | 79 | 36 (45.6%) | −$14.65 | −$60.98 |
| Rank ≥ 93% | 53 | 24 (45.3%) | −$10.61 | −$56.93 |

With the default Backtest rules, **83 signals** at the 90th percentile produced
**68 trades**. Eleven signals arrived during another trade or pending entry. Four
lacked complete prices. Entering five minutes after the signal and holding for five
minutes changes which signals can be traded. The difference from Analytics cannot be
attributed solely to execution timing.

| Matched 5-minute trades | Model hedge | NQ only |
| --- | ---: | ---: |
| Total net | +$922.50 | −$830.00 |
| Mean net per trade | +$13.57 | −$12.21 |
| Sample standard deviation per trade | $378.95 | $1,160.35 |

The hedge reduced variance by 89.3% in this sample. The paired change averaged
+$25.77 per trade, with a 95% session bootstrap interval from −$294.50 to +$300.52.
The interval includes zero. Gross P&L of $4,087.50 incurred $3,165 in costs.
The largest closed-trade drawdown was $3,045. The earlier seven ranked sessions
made $3,022.50 net across 37 trades. The later four lost $2,100 across 31 trades.
This is an exploratory comparison on just 11 dates.

The 93rd percentile measures rarity. It gives no direct estimate of the chance of convergence.
At the 90% cutoff, **35 of 79** large gaps occurred before 10:30 Eastern, although only
100 of 821 observations came from that period. A pooled threshold may pick up opening
volatility. A useful next test would rank gaps against the same time of day on earlier
sessions, then evaluate on untouched dates.

This short exploratory window was chosen to avoid a possible contract change visible in
December's generic series. The observations share rolling histories. The rows overlap
by construction, and these means are sensitive to outliers. Yahoo provides generic
front-month prices with no guarantee of contract continuity. It supplies neither a
historical queue here nor a scheduled news calendar. **The full three-check rule remains
untested on market data.** No price data from that run is distributed in this repository.

## Reproduce a report

Install the project as described in [README](README.md). These commands create standalone
HTML files with embedded data, with no browser network dependency.

```bash
python -m volsurface.stat_arb -o out/residuals.html
python -m volsurface.stat_arb --link-options -o docs/residuals.html
```

The second command adds a link back to the adjacent options page. It writes only
`docs/residuals.html`. Both commands build the import-only interface from
[`residuals.html.in`](src/volsurface/residuals.html.in) and the
[replay assets](src/volsurface/replay), including Geist and Geist Mono under the SIL Open Font License.
Regenerate the page when changing these files. Use the following for a personal
historical replay.

```bash
python -m pip install -e ".[fetch]"
python -m volsurface.stat_arb --yahoo 2026-10-27 2026-11-25 -o data/market.html
```

Add `--include-demo` to a Yahoo or CSV command to include a simulated source.
The file opens on the requested market or CSV source. Switching sources loads a separate set of closes,
model estimates, checks and outcomes. The same cost and cutoff choices apply to both.

The end date is exclusive. Yahoo limits five-minute history, so choose a recent window
of roughly one trading month if the example dates have expired. The provider labels bars
by their opening times. The loader intersects all three timestamps, keeps five-minute
intervals starting between 09:30 and 15:55 Eastern, and labels them by the close. Keep
reports and exports containing provider data private. Check for contract rolls and stale
quotes. Dated contracts from a licensed feed are preferable for a controlled study.

### CSV inputs

**Import prices** and the source selector accept a local bars file up to 8 MiB and
50,000 closes. The price file can include NQ queue sizes. Selecting a second CSV with
the single column `timestamp` supplies the scheduled news calendar, up to 8 MiB and
50,000 rows. A nonempty calendar must overlap the price sample in the browser. Only
use a calendar that covers the full sample. The browser refits the models locally.
Replacing the import or reloading clears the imported data. The Python command also
accepts event-level quotes and creates reusable reports.

```bash
python -m volsurface.stat_arb --bars data/bars.csv -o data/prices.html
python -m volsurface.stat_arb --bars data/bars.csv --quotes data/nq_book.csv --news data/events.csv -o data/book.html
```

All files are UTF-8 CSVs sorted by timestamp. Include a UTC offset or Z. The following
rows illustrate the formats. Supply at least 784 usable five-minute returns for a first
rank and one more adjacent close for its outcome. More history is needed when the ES
and ZN model lacks full rank.

**Bars** use strictly increasing five-minute close timestamps and positive decimal prices.
The last two columns are optional at-close NQ best sizes. Omit both for prices alone.

```csv
timestamp,es,nq,zn,bid_size,ask_size
2026-02-26T14:20:00-05:00,6000,23062.50,110,96,104
2026-02-26T14:25:00-05:00,5993.75,23044.50,110,82,78
```

**Quotes** override any snapshot columns in the bars input. Supply a complete NQ
best-bid/offer event stream in exchange order. The last event in (t−5 min, t] gives the
snapshot. Without an event the queue is unknown. OFI sums best-quote changes and needs
a preceding quote no older than five minutes at the start boundary. Sequence gaps
inside an interval must be identified upstream.

```csv
timestamp,bid,ask,bid_size,ask_size
2026-02-26T14:19:59.100-05:00,23062.25,23062.50,94,108
2026-02-26T14:19:59.600-05:00,23062.25,23062.50,96,104
```

**Events** are scheduled release times known in advance, on five-minute boundaries.
The full screen excludes closes from five minutes before through 15 minutes after each
release, inclusive. Omitting the calendar leaves the news check unknown. Only supply a
header-only calendar when the absence of events has been verified.

```csv
timestamp
2026-02-26T14:00:00-05:00
```

## Model choices

- **Blue tick.** Calculate simple five-minute returns in basis points. Fit
  `r_NQ = a + b × r_ES + c × r_ZN + error` by least squares on the previous 120 valid
  returns. Use current ES and ZN returns to explain the current NQ move. Multiply the
  previous NQ close by `1 + fitted_return / 10000`. Subtract fitted from actual return
  for the signed gap. Training can span sessions, but no return bridges a missing bar.
- **Checks.** Require the gap's absolute rank to meet the selected threshold (90% by
  default), its sign to match `(bid size − ask size) / (bid size + ask size)`, and
  a lower rolling RMSE from adding this queue term to the model. The latter comparison
  requires all 663 preceding paired, walk-forward errors. Each fit excludes its own
  observation. No missing depth is imputed. This queue convention and the training window
  are explicit research choices because the narrated model's exact specification is unknown.
- **Path.** Signed area of the last 12 uninterrupted five-minute increments on the
  cumulative ES and NQ log-price path measures its orientation. A positive sign can
  be consistent with an ES-first move in co-moving markets. Neither causal leadership
  nor within-bar event order follows from the sign. This is a diagnostic only.
- **Frozen gap.** At entry t, hold the two return sensitivities fixed and apply them
  to the next factor moves. Add
  `10000 × [ΔNQ − NQ_t × (b × ΔES/ES_t + c × ΔZN/ZN_t)] / NQ_(t−1)`
  to the entry gap. This uses the original denominator and adds no new intercept.
  A smaller absolute value counts as narrower. A move through zero can be profitable
  even if the gap ends farther away.
- **Two-leg outcome.** For a nonzero gap let `s = −sign(gap)`. Mark `s` NQ contracts
  and `−s × round(b × 20 × NQ_t / (50 × ES_t))` ES contracts to the next close, rounding
  halves away from zero. ZN remains an unhedged explanatory factor. Charge $2.50 per
  contract per side and half a tick per fill by default. One NQ tick is $5 and one ES
  tick is $12.50. The assumptions are adjustable. Concurrent closing fills, latency,
  spreads, queue priority and passive impact would require executable quotes and trades.
  The replay neither submits orders nor simulates a fill engine.

## Verification

`python -m pytest -q` runs the Python suite and checks browser fit parity if Node.js is
available. `node --test tests/test_*.js` exercises the
offline importer and simulator, including future-price isolation, session boundaries,
non-overlap, transaction costs, small samples and matched hedge statistics.

## How the seven research summaries informed the design

This map uses the supplied research blueprint. It records which ideas the replay tests
and the evidence still needed for the more specialized models. The individual papers
were not supplied for independent review.

| Paper in the blueprint | What the replay uses | What remains to test |
| --- | --- | --- |
| 1 · Cont, Kukanov & Stoikov | Signed best-quote event OFI when quote data exists. The static queue fraction is separate. | Compare depth-normalized OFI across sub-minute horizons with subsequent returns. |
| 2 · Garrison, Jain & Paddrik | Synchronized prices provide a baseline for cross-asset effects. | Matched ES and NQ event streams are needed for lagged cross-flow and structural VAR estimates. |
| 3 · Chahdi, Rosenbaum & Szymanski | Cost sensitivity illustrates the importance of execution. | Fit queue replenishment and passive impact with event times and fills before modeling resting orders. |
| 4 · Guo et al. | The signed-area feature is one component of a level-two path signature. | Compare a time-augmented signature model to the simple regression on held-out sessions. |
| 5 · Takahashi | Scheduled-news exclusion and a 15-minute frequency chart. | Estimate time-specific liquidity effects and separate simultaneous returns and flow. |
| 6 · Cartea, Cucuringu & Jin | Pairwise signed area on ES and NQ. | A directed network and clustering require a larger universe and stability tests. |
| 7 · Hafsi, Lillo & Szymanski | Adjustable cost scenarios expose the sensitivity of the gross result. | Estimate a queue-sensitive propagator from signed trades and depth. Compare it with simpler benchmarks on new data. |

The next experiment needs synchronized, sequenced ES and NQ quotes and trades, plus
the scheduled release calendar. First compare the fixed price rule, a
time-of-day rank, and the additional book checks on the same held-out sessions. Only
then evaluate whether a more complex execution model materially changes the conclusion.
