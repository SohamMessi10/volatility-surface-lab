# Quant portfolio roadmap

Notes and plan from a planning chat on 26 December 2026. Keep a copy in each quant repo, so that anyone (or any AI assistant) opening the repo knows what is being built next and why.

Goal: turn five solid infrastructure projects into a portfolio that also shows research judgment, on real data, with results a recruiter can see in one click.

Status: a box is ticked only when the item is finished and checked. Started items have a note.

## What the chat decided

- Expand finished projects instead of starting new ones, the way VolLens is being expanded now.
- Order: finish VolLens, then PathForge, then the market-making bot in Market Microstructure Playground.
- Work through every gap in the critique below.

## The critique

| # | Gap | Fix |
|---|---|---|
| 1 | No strategy research. The projects price, match and monitor, but none tests a trading idea. | Backtests with costs and out-of-sample results |
| 2 | Too wide. Fourteen projects across three areas hide what you are. | Feature about six, strongest first |
| 3 | Mostly synthetic data | Real market data in each quant project |
| 4 | No numbers in the profile descriptions | One measured figure per project |
| 5 | Docket, the prize winner, is buried mid-page | Move it to the top |
| 6 | Hardly anything is live | Host two or three demos |

Corrections after reading the repos:

- Gap 4 is only a profile problem. The PathForge, VolLens, Risk Monitor, Playground and FinSight READMEs already have measured results.
- Gap 3 is partly closed. VolLens can already fetch live SPY option chains, and FinSight uses Yahoo Finance when it can reach it. PathForge, Risk Monitor and Playground have no real-data path yet.

## Rules for every backtest

- Write down the hypothesis, the parameters and the pass/fail test before looking at results.
- Use only information available at the time. Signals from day t trade on day t+1 or later.
- Charge costs (spread, fees, slippage), and show results at zero, expected and double cost.
- Hold back a final test period. Run it once, at the end.
- Compare with a simple baseline, such as buy-and-hold or a fixed rule.
- Report the number of variants tried, and give Sharpe ratios with confidence intervals.
- Publish the result even if the strategy loses money. An honest negative result still shows good research.
- Do not commit Yahoo data. Commit the fetch script, the date range and a checksum.

## Work plan

### 1. VolLens (volatility-surface-lab): finish first

- [ ] Finish the current expansion. Check the branch claude/vibrant-fermat-uc40ge for unmerged work.
  *2026-12-26: that branch is fully merged. The statistical arbitrage section is still open; its code is not in this repo.*
- [x] Turn on GitHub Pages. The report is already in docs/, so this is the quickest live demo.
- [x] Save a daily SPY snapshot with vsl fetch. Start early, because Yahoo gives current chains, not history.
  *2026-12-26: `volsurface.snapshot` and a Mac scheduler are installed on the Mac.*
  *2026-12-28: the first real snapshot was saved by the schedule.*
- [x] Research question: is implied volatility higher than the volatility that follows, after costs? Use VIX and SPY daily history for the long backtest, and the saved snapshots as a later check.
  *2026-12-26: pre-registered and run on S&P 500 and VIX history. Both rules failed the final test. The snapshot check comes later, once enough days are saved.*

Done when: the demo link works and the README has an out-of-sample result with costs.

### 2. PathForge: price off a VolLens surface

- [ ] Load the fitted SVI slices from the VolLens fit.json.
- [ ] Build a local-volatility grid from the surface with Dupire's formula. Refuse surfaces that fail the VolLens arbitrage check.
- [ ] Add dividend or forward support. PathForge has none today, and VolLens surfaces are defined against the forward.
- [ ] Add a local-volatility path simulator in C++, keeping results bit-identical for any thread count.
- [ ] Key test: reprice the vanilla options used to fit the surface. Report the error in vol points, and separate Monte Carlo noise from time-step bias.
- [ ] Price a barrier and an Asian option under flat vol, local vol and Heston. Show how much the model choice changes the price.
- [ ] Research question: does delta hedging with the surface leave less hedging error than hedging with one flat vol?
- [ ] Fix the README badge and clone command, which still use the old name Monte-Carlo-Pricing-Engine.

Done when: vanillas reprice within a stated tolerance, and one command goes from SPY quotes to an exotic price.

### 3. Market Microstructure Playground: market-making bot

- [ ] Add a simulated order flow with random arrivals, cancels and some informed traders.
- [ ] Baseline bot: fixed spread around the mid price.
- [ ] Main bot: Avellaneda–Stoikov, which shifts its quotes as inventory builds up.
- [ ] Add fees and order latency. The engine models neither.
- [ ] Split profit into spread earned, losses to informed traders, inventory moves and fees.
- [ ] Compare both bots over many random seeds, with confidence intervals.
- [ ] Replay a real order-data sample, such as LOBSTER's free files, after checking its terms.
- [ ] Host the existing replay pages from docs/demo/.

Done when: the README shows when the bot makes money, when it loses, and why.

Caveat to state: profit against simulated flow shows how the strategy behaves. It is not evidence of a real edge.

### 4. FinSight: home for the daily-price strategy

- [ ] Add a small backtest module on the stored daily prices.
- [ ] Test one simple idea, such as 12-month momentum skipping the latest month, against equal-weight buy-and-hold.
- [ ] Make the backtest fail if any ticker used the synthetic fallback, so fake prices can never reach a result.
- [ ] State survivorship bias. A list of today's tickers leaves out companies that failed.
- [ ] Run docker-compose up --build once. The README says it has never been run to completion.

Done when: one command reproduces the full results table.

### 5. Streaming Risk Monitor: real feed

- [ ] Add a converter from real intraday prices to the feed format.
- [ ] Compare the real alert rate with the Student's t prediction. Real returns have fatter tails, so expect more alerts.
- [ ] Research question: is volatility higher after an alert than at matched times without one?

Done when: the README shows predicted and actual alert rates side by side.

## Profile README

- [ ] Put Docket first, with its two Cal Hacks 13.0 prizes.
- [ ] Feature six: Docket, PathForge, VolLens, Market Microstructure Playground, Streaming Risk Monitor, and either FinSight (once it has a backtest) or Inference Bench.
- [ ] Move the rest to a short "Other projects" line.
- [ ] Add one measured number to each. These are already in the repos:
| Project | Figure |
|---|---|
| PathForge | 281M paths/s for a European call on 8 threads (Apple M3) |
| VolLens | SVI fit within 0.09 vol points of the true surface (noise-free synthetic market) |
| Market Microstructure Playground | About 190,000–210,000 events/s on the typical workload, single thread, pure Python |
| Streaming Risk Monitor | 145,000 events/s; 19 of 20 injected jumps caught, 0 false alerts (default synthetic feed) |
| FinSight | +63.5% F1 over a standard-deviation baseline (synthetic labels) |

## Starting a session in one of these repos

Paste this into your AI assistant:

> Read PROJECT_ROADMAP.md, README.md and PROGRESS.md if there is one. Work on this repo's section only, starting with the first unticked box. Follow the backtest rules. Add tests, report only numbers you measured, and tick a box only when it is finished and checked.
