// Second Wind: a cbBTC/USDC bot for make.fun's 24-hour BTC race (agent-fun/bars-replay/v1).
// The rule lives in strategy.ts; this file only turns its moves into orders.
//
// Each batch brings one closed 1-minute bar. The bot answers with at most one order, which
// fills at the next bar's open. No clock, no randomness: the same bars give the same orders.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';
import { Rider, type Plan } from './strategy.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 500;      // wide: a slice is small, so a refusal would only cost the plan
const MIN_NOTIONAL = 1_000_000n;   // 1 USDC, the smallest order the replay takes
const GUARD_NOTIONAL = 2_000_000n; // the 2 USDC round trip that meets the race's one-trade bar
const GUARD_BARS = 3;              // bars the guard round trip takes before the plan may trade

// The numbers come from a search over 398 past 24-hour windows, scored by how often the rule
// beat every bot of a 4,000-bot mock field, not by its average PnL. They were tuned on windows
// that start at 18:15 UTC, like this race, then checked on windows starting at every hour of the
// day, so that a setting which only suited the 18:15 cut of those days would not be kept.
const PLAN: Plan = {
  // Leg 1, the first pullback: 0.4% under the high of the window so far (4 hours at most).
  // Out at +1.5%, at -1.5%, or 0.8% under the peak once the peak stood 0.4% over cost.
  // A wider target or a time limit did not win more often; a 1% stop lost the dev window.
  first: { look: 240, dip: 0.004, bounce: 0, takeProfit: 0.015, stop: 0.015, trailAfter: 0.004, trail: 0.008, maxBars: 0, entries: 1 },
  // Leg 2, the washout: 2.25% under the 12-hour high, bought at once and held to the end.
  // No target: the days this leg wins are the days the bounce runs into the close. The 12-hour
  // high (the 6-hour one won as often at 18:15) won more often at the other start hours.
  second: { look: 720, dip: 0.0225, bounce: 0, takeProfit: 0, stop: 0.015, trailAfter: 0, trail: 0, maxBars: 0, entries: 1 },
  firstBar: 5,     // the first bars only set the high the pullback is measured from
  slices: 10,      // ten orders of a tenth each: about 0.7 bps of price impact a slice, not 7
  endBars: 8,      // sell what is left over the last eight bars, not in the replay's one closing sale
  totalBars: 1440, // 24 hours of 1-minute bars
};

const rider = new Rider(PLAN);

await runBars({
  onBatch(state): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    const price = Number(close);
    const seq = state.seq - state.warmupBars;
    if (seq < 0) {
      rider.watch(price);
      return [];
    }
    const pos = state.positions.get(SYMBOL);
    const qty = pos ? pos.qty : 0n;

    // The guard: one tiny buy on the first bar, sold on the next, so the entry has a trade
    // even on a day when neither leg finds its dip.
    if (seq < GUARD_BARS) {
      rider.watch(price);
      if (seq === 0 && state.cash >= GUARD_NOTIONAL) return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: GUARD_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      if (seq > 0 && qty > 0n) return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      return [];
    }

    const holding = qty > 0n && pos !== undefined && pos.cost > 0n;
    const gain = holding ? Number(state.value(SYMBOL, qty)) / Number(pos.cost) - 1 : 0;
    const move = rider.decide({ seq, price, holding, gain });

    if (move.kind === 'buy') {
      const spend = move.parts <= 1 ? state.cash : state.cash / BigInt(move.parts);
      if (spend < MIN_NOTIONAL) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    if (move.kind === 'sell' && qty > 0n) {
      const part = move.parts <= 1 ? qty : qty / BigInt(move.parts);
      if (part <= 0n) return [];
      return [{ side: 'sell', symbol: SYMBOL, qty: part, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
