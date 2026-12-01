# btc-race-4h-20261201-1000

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/akhmadfitriyanramadhan23-wq/btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/akhmadfitriyanramadhan23-wq/btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A trading bot for the BTC scalp race: it trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute bars, starting with $1,000 of paper money, long only, one bar of fill latency, about 26 bps of round-trip cost at full size.

## Strategy

- **Mean-reversion dip ladder:** a 10-bar return of −25 bps or worse opens a position — the dev window's closes revert after sharp 10-bar drops, while 10-bar rallies show no continuation from the fill price, so only dips are bought, never breakouts.
- **Scale in slowly:** one $100 unit per bar toward $800 on a dip, pyramiding to $1,000 if the dip deepens. One unit per bar keeps each fill's pool impact near 1–2 bps; a full-size $1,000 fill at one open would pay ~14 bps of impact alone, more than the edge.
- **Scale out the same way:** at most 2 units per bar. Trim to half the position at +60 bps from average entry, exit fully at +120 bps, stop out at −70 bps, and exit fully after 60 bars held so capital turns over even in flat markets.
- **Costs:** every buy is exactly $100 (the minimum notional) and every sell slice is sized to be worth at least $100 at the latest close, so no order is ever rejected as dust. max_slippage_bps is 100 (1%) on every order.
- Fully deterministic: every decision is integer arithmetic on the closes the harness sent; no clock, no environment, no randomness.

## Dev-window results (grade-local, frozen 24h dev window)

- Net PnL: +11.72 USDC (return 1.17%)
- Trades: 240 (1 rejected — a buy sent on the final batch, with no next bar to fill it; harmless)
- Win rate: 58.8%
- Max drawdown: 1.37%
- Fees: 10.09 USDC
- Action log: deterministic — two grade-local runs reproduced byte for byte

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=4g7knchf&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
