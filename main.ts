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

const PLAN: Plan = {
  first: { look: 240, dip: 0.004, bounce: 0, takeProfit: 0.015, stop: 0.015, trailAfter: 0.003, trail: 0.008, maxBars: 1200, entries: 1 },
  second: { look: 360, dip: 0.0225, bounce: 0, takeProfit: 0, stop: 0.015, trailAfter: 0, trail: 0, maxBars: 0, entries: 1 },
  firstBar: 5,
  slices: 10,
  endBars: 8,
  totalBars: 1440,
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
