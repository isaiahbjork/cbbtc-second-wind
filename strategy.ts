// Second Wind: the decision rule, kept apart from the wire so it can be read and tested alone.
//
// The bot is long only and holds at most one position, always bought and sold in slices so that
// no single fill moves the pool much. It runs up to two legs in a window:
//
//   leg 1  the first pullback: once the close sits a little under the high of the last few
//          hours, buy full size, then leave on a take profit, a stop, a trail or a time limit
//   leg 2  the washout: after leg 1 is over, wait for a much deeper drop under the recent
//          high, buy full size and hold it to the end of the window unless the stop is hit
//
// Whatever is still held near the end is sold over the last bars in slices, because the
// replay's own closing sale would pay the whole position's price impact at once.

export type Leg = {
  look: number;        // bars of closes the "recent high" is taken over
  dip: number;         // buy once the close is this far under that high (0.004 = 0.4%)
  bounce: number;      // and has come back this far off its low since then (0 = at once)
  takeProfit: number;  // leave at this gain over cost, fees included (0 = none)
  stop: number;        // leave at this loss under cost (0 = none)
  trailAfter: number;  // the trail wakes once the peak stood this far over cost
  trail: number;       // leave once the close is this far under the peak (0 = none)
  maxBars: number;     // leave after holding this many bars (0 = none)
  entries: number;     // how many times this leg may buy
};

export type Plan = {
  first: Leg | null;
  second: Leg | null;
  firstBar: number;    // no entry is decided before this bar
  slices: number;      // every entry and every exit is cut into this many orders, one a bar
  endBars: number;     // start selling this many bars before the last batch
  totalBars: number;   // batches in the window
};

// What the account looks like on the batch being answered.
export type View = {
  seq: number;         // the batch's number, 0 for the first bar of the window
  price: number;       // the latest close
  holding: boolean;    // a position is open
  gain: number;        // its value at the latest close over its cost, minus 1 (0 when flat)
};

// buy: spend cash / parts. sell: sell quantity / parts. parts 1 means all of it.
export type Move = { kind: 'none' } | { kind: 'buy'; parts: number } | { kind: 'sell'; parts: number };

const NONE: Move = { kind: 'none' };

export class Rider {
  readonly plan: Plan;
  private closes: number[] = [];
  private leg = 1;
  private legEntries = 0;
  private armed = false;
  private armLow = Infinity;
  private peak = 0;
  private held = 0;
  private buyLeft = 0;
  private sellLeft = 0;
  private exiting = false;

  constructor(plan: Plan) {
    this.plan = plan;
  }

  // A bar the bot only watches (before it may trade): keep the close for the lookbacks.
  watch(price: number): void {
    this.closes.push(price);
  }

  private high(look: number): number {
    const c = this.closes;
    let m = 0;
    for (let i = Math.max(0, c.length - look); i < c.length; i++) if (c[i]! > m) m = c[i]!;
    return m;
  }

  decide(view: View): Move {
    const { plan } = this;
    const price = view.price;
    this.closes.push(price);
    const left = plan.totalBars - 1 - view.seq; // batches still to come
    if (left <= 0) return NONE;                 // an order decided on the last batch is refused

    if (view.holding || this.buyLeft > 0) {
      this.held++;
      if (price > this.peak) this.peak = price;
    }

    // an exit already under way: one more slice
    if (this.sellLeft > 0) {
      if (!view.holding) this.sellLeft = 0;
      else {
        const parts = this.sellLeft;
        this.sellLeft--;
        return { kind: 'sell', parts };
      }
    }
    if (this.exiting) {
      if (view.holding) return { kind: 'sell', parts: 1 }; // a refused last slice: finish the exit
      this.exiting = false;
    }

    // an entry already under way: one more slice, unless an exit rule below cuts it short
    let move: Move = NONE;
    if (this.buyLeft > 0) {
      move = { kind: 'buy', parts: this.buyLeft };
      this.buyLeft--;
    }

    const rules = this.leg === 2 && plan.second ? plan.second : plan.first;
    if (view.holding) {
      if (!rules) return move;
      const g = view.gain;
      const peakGain = (this.peak * (1 + g)) / price - 1; // the peak close over the average cost
      let out = false;
      if (plan.endBars > 0 && left <= plan.endBars) out = true;
      if (rules.takeProfit > 0 && g >= rules.takeProfit) out = true;
      if (rules.stop > 0 && g <= -rules.stop) out = true;
      if (rules.trail > 0 && (rules.trailAfter === 0 || peakGain >= rules.trailAfter) && price <= this.peak * (1 - rules.trail)) out = true;
      if (rules.maxBars > 0 && this.held >= rules.maxBars) out = true;
      if (!out) return move;
      const parts = Math.max(1, Math.min(plan.slices, left));
      this.buyLeft = 0;
      this.sellLeft = parts - 1;
      this.exiting = true;
      this.armed = false;
      this.armLow = Infinity;
      return { kind: 'sell', parts };
    }
    if (move.kind === 'buy') return move;

    // flat: look for the next entry
    if (this.leg === 1 && plan.second && this.legEntries >= (plan.first ? plan.first.entries : 0)) {
      this.leg = 2;
      this.legEntries = 0;
      this.armed = false;
      this.armLow = Infinity;
    }
    const L = this.leg === 1 ? plan.first : plan.second;
    if (!L || this.legEntries >= L.entries || view.seq < plan.firstBar) return NONE;
    if (plan.endBars > 0 && left <= plan.endBars + plan.slices) return NONE;

    const high = this.high(L.look);
    if (!this.armed && price <= high * (1 - L.dip)) {
      this.armed = true;
      this.armLow = price;
    }
    let go = false;
    if (this.armed) {
      if (price < this.armLow) this.armLow = price;
      if (L.bounce === 0 || price >= this.armLow * (1 + L.bounce)) go = true;
      // leg 1 lets go of a dip that has all but healed; leg 2 keeps waiting for its bounce
      if (this.leg === 1 && price > high * (1 - L.dip * 0.3)) {
        this.armed = false;
        this.armLow = Infinity;
      }
    }
    if (!go) return NONE;
    this.legEntries++;
    this.peak = price;
    this.held = 0;
    this.armed = false;
    this.armLow = Infinity;
    const parts = Math.max(1, plan.slices);
    this.buyLeft = parts - 1;
    return { kind: 'buy', parts };
  }
}
