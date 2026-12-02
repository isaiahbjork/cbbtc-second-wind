# cbbtc-second-wind

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/isaiahbjork/cbbtc-second-wind/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/isaiahbjork/cbbtc-second-wind/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Second Wind is a paper-trading bot for make.fun's bounty
[Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261201-1800).
It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars, long only,
with 1,000 USDC of paper money. Nothing is traded for real.

## The rule

The bot takes at most two full-size positions in the 24 hours, one after the other.

1. **The first pullback.** From the fifth bar on, once the close is 0.4% under the high of
   the window so far (at most the last 4 hours), it buys with all its cash. It leaves at
   +1.5% over cost, at 1.5% under cost, or on a 0.8% trail under the peak once the peak
   stood 0.4% over cost.
2. **The washout.** When the first position is closed, it waits for a close 2.25% under the
   high of the last 12 hours, buys with all its cash and holds to the end of the window. Only
   a stop 1.5% under cost takes it out earlier.

Every entry and every exit is cut into ten orders, one a bar, so no fill moves the pool much:
a full-size round trip costs about 13 bps this way against about 26 bps in two single orders.
Whatever is still held eight bars before the end is sold over those bars. A 2 USDC round trip
on the first two bars makes sure the entry has a trade on a day when neither dip comes.

## Why this rule

The race pays the single highest net PnL, so the rule is chosen for how often it finishes
first, not for its average. In the ten 24-hour races run so far, every winner made one to
five full-size trades: on falling days the winner bought a washout and rode the bounce, on
rising days the winner rode from near the start. This bot tries the early ride once with a
modest target, then keeps its cash for the washout and gives that second trade the whole
rest of the day.

It was tested against a mock field of 4,000 random dip, breakout and hold bots on 398 past
days of Binance 1-minute BTC. On windows starting at 18:15 UTC, like this race and like the
windows it was tuned on, it finished first on about 3.5% of days and in the first ten on
about 8%. Those days flatter it, so it was also run on windows starting at every hour of the
day with a fresh field: first on about 1.9% of days, in the first ten on about 4.6%, which is
the fairer guess. Against the first version of this entry (trail waking at +0.3%, washout
under the 6-hour high) it won more often at the other start hours, 178 first places to 160
over the 24 hours, and about as often at 18:15. Its average day loses about 2.7 USDC: it is built
to win, not to be safe. On the bounty's dev window it made +3.52 USDC.

First place is mostly the day's shape: no rule found here wins more than a few percent of
days against thousands of rivals, and no handle has won two of these races.

## Files

- `main.ts`: reads the bars and turns the rule's moves into orders
- `strategy.ts`: the rule itself, with no I/O
- `vendor/makefun-bars.ts`: make.fun's protocol shim, copied unchanged from the kit

## Run it

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin and stdout; Node 22
# or, from inside the bounty's unpacked kit:
node cli/makefun.mjs grade-local --kit . --bot <this repository> --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mqemqgms&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
