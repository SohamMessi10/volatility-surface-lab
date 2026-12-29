# Pre-registration: is implied volatility higher than the volatility that follows, after costs?

Written 2026-12-26 and committed before any result was computed. Changes after that go in
"Amendments" at the bottom; nothing above it is edited.

## Hypothesis

A seller of one-month S&P 500 variance, struck at the VIX, earns a positive average profit after
costs, because implied variance exceeds the realized variance that follows.

This is a known effect with a large literature, and the 2008 and 2020 volatility spikes are public
knowledge. The final period is therefore *unused* in this study, but it is not a surprise. The open
questions are the size after costs, the uncertainty, and the tail.

## Data

| Period | Entries | Index | VIX |
|---|---|---|---|
| Development | up to 2018-12-31 (last expiry too) | S&P 500 close, from the `arch` package, 1999-01-04 to 2018-12-31 | Cboe VIX close, via the `datasets/finance-vix` GitHub mirror |
| Final (run once) | 2019-01-01 or later, last expiry by 2026-12-24 | `^GSPC` close, Yahoo | `^VIX` close, Yahoo |

The index is used rather than SPY because VIX is computed from S&P 500 index options.

## Trade

1. Day *t*: the signal is computed from closes up to and including *t*.
2. Day *t+1*, at the close: sell variance at strike K = VIX close of *t+1*.
3. Hold 21 trading days. Realized vol is RV = 100 * sqrt(252/21 * sum of squared close-to-close log
   returns).
4. Profit in vol points per unit of vega notional: **(K^2 - RV^2) / (2K) - cost**. Held to expiry.
   No cap on losses.
5. The expiry day is the next signal day, so trades never overlap (22 trading days per cycle).

Costs, in vol points per trade: 0, **1.0 (expected)**, 2.0. The 1.0 is an assumption, not a
measurement. It has to cover the spread on a whole strip of options plus daily hedging.

## Rules tested (two, no parameter search)

- **A, always short** (primary): sell every cycle.
- **B, filtered** (secondary): sell only if VIX on day *t* is above the realized vol of the 21 days
  ending on *t*; otherwise stay flat at zero profit and zero cost.

Baselines: buy-and-hold of the index over the same cycles (price return, no dividends) for A;
A itself for B.

## Pass/fail, on the final period at expected cost

- **A passes** if the lower end of the 95% confidence interval of its mean profit is above zero.
- **B passes** if the lower end of the 95% interval of (B minus A) mean profit is above zero.

Intervals: circular block bootstrap, blocks of 3 cycles, 10,000 resamples, seed 0, percentile
method. The same resamples give the interval of the annualized Sharpe ratio (252/22 cycles a year).

Reported whatever the outcome: results at all three costs, worst cycle, maximum drawdown, share of
winning cycles, and the range of A's mean over all 22 possible start days.

## Known weaknesses

- VIX^2 is close to, but not exactly, a tradable variance-swap rate. No option quotes are used.
- Losses are rare and very large, so percentile bootstrap intervals are likely too narrow.
- Margin is ignored. A real seller could be forced out during a spike.

## Amendments

None.
