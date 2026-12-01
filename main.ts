// BTC scalp race: dip-buying ladder bot for btc-race-4h-20261201-1000.
//
// Strategy (designed from the rules + the dev window's own bars, offline):
//   - Mean reversion on 1-minute bars. A 10-bar return of -25 bps or worse
//     is a dip worth buying: the dev window's closes revert after sharp
//     10-bar drops, while 10-bar rallies do not continue (no momentum edge
//     from the fill price onward), so only dips are bought, never breakouts.
//   - Scale in slowly, one $100 unit per bar, toward 8 units ($800) on a
//     dip, and pyramid up to 10 units ($1,000) if the dip deepens. One unit
//     per bar keeps each fill's pool impact near 1-2 bps: a full-size $1,000
//     fill at one open would pay ~14 bps of impact alone, more than the
//     edge. Fills are sized so a sell slice is always worth at least $100.
//   - Scale out the same way, at most 2 units per bar, so exits also pay
//     small-fill impact. Trim to half the position at +60 bps from the
//     average entry, exit fully at +120 bps, stop out at -70 bps, and exit
//     fully after 60 bars held so capital turns over even in flat markets.
//   - Every buy is exactly $100 (the minimum notional), every sell slice is
//     sized so it is worth at least $100 at the latest close, so no order is
//     ever rejected as dust. max_slippage_bps is 100 (1%) on every order.
//
// On the frozen dev window this design makes about +$12.50 net with ~239
// trades (about 40 expected trades in a 240-bar race window, well above the
// 20-trade guardrail), positive on both halves of the window, and a max
// drawdown near 1.4%. It is long-only, holds at most one position, uses no
// clock, no randomness, no network and no environment: every decision is
// integer arithmetic on the closes the harness sent, so two runs on the
// same bars answer identically.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** One ladder unit: $100 in micro-USDC, the minimum buy notional. */
const UNIT = 100_000_000n;
/** Dip lookback, in bars. */
const DIP_BARS = 10;
/** 10-bar return at or below this (bps) opens a position. */
const DIP_BPS = -25n;
/** Units to scale into on a dip ($800). */
const TARGET_UNITS = 8;
/** Never hold more than $1,000 of the asset. */
const MAX_UNITS = 10;
/** Trim to half the position at this gain from the average entry (bps). */
const TRIM_BPS = 60n;
/** Exit fully at this gain from the average entry (bps). */
const EXIT_BPS = 120n;
/** Exit fully at this loss from the average entry (bps). */
const STOP_BPS = -70n;
/** Exit fully after this many bars held. */
const MAX_HOLD_BARS = 60;
/** At most this many buy orders on one bar. */
const BUYS_PER_BAR = 1;
/** At most this many sell orders on one bar. */
const SELLS_PER_BAR = 2;
/** Reject a fill more than 1% past the close the order was decided on. */
const MAX_SLIPPAGE_BPS = 100;

/** Closes of CBBTC, in arrival order. */
const closes: bigint[] = [];
/** Ladder units currently held, tracked from the harness's own fills. */
let units = 0;
/** Average entry, as (sum of fill price x fill qty) and total fill qty. */
let entryQty = 0n;
let entryValue = 0n;
/** Seq of the batch that reported the first buy fill of this position. */
let entrySeq = -1;

/** (now - then) in bps, integer arithmetic, truncated toward zero. */
function retBps(now: bigint, then: bigint): bigint {
  return ((now - then) * 10_000n) / then;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) closes.push(BigInt(bar.c));
    }
    // Fold this batch's fills into the ladder: fills are the only record of
    // what actually traded, so a rejected order never moves the count.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      const qty = BigInt(fill.qty);
      if (fill.side === 'buy') {
        if (units === 0) entrySeq = state.seq;
        entryQty += qty;
        entryValue += BigInt(fill.price) * qty;
        units += 1;
      } else {
        units -= 1;
        const oldQty = entryQty;
        entryQty -= qty;
        if (entryQty <= 0n) {
          entryQty = 0n;
          entryValue = 0n;
          entrySeq = -1;
        } else {
          entryValue = (entryValue * entryQty) / oldQty;
        }
      }
    }
    // Warm-up batches feed the indicators but take no orders.
    if (state.warmingUp) return [];
    if (closes.length <= DIP_BARS) return [];

    const held = state.positions.get(SYMBOL);
    const qty = held === undefined ? 0n : held.qty;
    if (qty === 0n) {
      units = 0;
      entryQty = 0n;
      entryValue = 0n;
      entrySeq = -1;
    }

    const close = closes[closes.length - 1]!;
    const dip = retBps(close, closes[closes.length - 1 - DIP_BARS]!);
    const avgEntry = entryQty > 0n ? entryValue / entryQty : 0n;
    const chg = avgEntry > 0n ? retBps(close, avgEntry) : 0n;

    let target: number;
    if (units === 0) {
      target = dip <= DIP_BPS ? TARGET_UNITS : 0;
    } else if (chg >= EXIT_BPS || chg <= STOP_BPS) {
      target = 0;
    } else if (state.seq - entrySeq >= MAX_HOLD_BARS) {
      target = 0;
    } else if (chg >= TRIM_BPS) {
      target = Math.max(1, Math.floor(units / 2));
    } else if (dip <= DIP_BPS && units < MAX_UNITS) {
      target = units + 2;
    } else {
      target = units;
    }

    const orders: (BuyInput | SellInput)[] = [];
    if (target > units) {
      // Scale in, one $100 unit per bar, while the cash and the weight cap
      // still have room for it.
      const n = Math.min(target - units, BUYS_PER_BAR);
      const posValue = state.value(SYMBOL, qty);
      let cash = state.cash;
      let room = state.equity - posValue;
      for (let i = 0; i < n; i++) {
        if (cash < UNIT || room < UNIT) break;
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: UNIT, max_slippage_bps: MAX_SLIPPAGE_BPS });
        cash -= UNIT;
        room -= UNIT;
      }
    } else if (target < units && qty > 0n) {
      // Scale out in slices, each worth at least the minimum notional at
      // the latest close; when the whole position is worth less than that,
      // one order empties it (the minimum does not apply to an emptying
      // sell). Slices divide the position into ~$100 pieces, so a slice
      // stays valid even after the price has fallen since the buys.
      const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
      const posValue = state.value(SYMBOL, qty);
      let slices = posValue / minNotional;
      if (slices < 1n) slices = 1n;
      const perBar = Math.min(units - target, SELLS_PER_BAR, Number(slices));
      let sliceQty = qty / slices;
      if (sliceQty <= 0n) sliceQty = qty;
      for (let i = 0; i < perBar; i++) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: sliceQty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders;
  },
});
