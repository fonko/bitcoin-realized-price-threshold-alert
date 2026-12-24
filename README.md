# Bitcoin Realized Price Alert

**English** · [Español](README.es.md)

A Chrome extension (Manifest V3) that alerts you when the Bitcoin price is below its **realized price** + 15%.

## What it does

- Checks the BTC price every minute (Coinbase, with Binance as a fallback).
- Compares it with the zone `0 – realized price + X%` (15% by default): any price below that limit counts as inside the zone.
- **Inside the zone:** the icon turns green with a ✓, the badge shows "ZONA", and a persistent notification appears.
- **Outside the zone:** the icon stays gray and the badge shows the distance to the realized price (for example `+53%`). This only happens when the price rises above the limit. It can optionally notify you when the price leaves the zone.
- The popup shows the price, realized price, distance, range limits and a bar with the green zone.
- It only alerts when the state changes, not on every check.

## Miners section

The popup also estimates how comfortable Bitcoin miners are. It covers **electricity only** (no hardware, hosting, staff or financing), so it is a rough estimate.

- kWh per block = `difficulty × 2^32 / 1e12 × efficiency (J/TH) / 3.6e6`
- Cost per BTC = `kWh × price per kWh / BTC per block` (reward plus fees, averaged over the last 144 blocks)
- Price / cost = `BTC price / cost per BTC`; breakeven price per kWh = `BTC price × BTC per block / kWh`

Default assumptions: **20 J/TH** and **$0.045/kWh**, J.P. Morgan's December 2025 estimate as cited by third parties. Both can be changed in the settings.

| State | Condition |
| --- | --- |
| Stressed (`En estrés`) | price/cost < 1.0, or < 1.25 while Hash Ribbons is `Down` |
| Comfortable (`Holgados`) | price/cost ≥ 1.5 and Hash Ribbons is not `Down` |
| Tight (`Ajustados`) | everything else |

To avoid flapping, leaving a state requires crossing the threshold by 2% (changes caused by Hash Ribbons apply immediately). The section also shows the Puell Multiple and the next difficulty adjustment. The optional notification (off by default) fires only when the state changes; it describes the data and is not a buy or sell signal.

## Installation

1. Clone or download this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the repository folder (the one containing `manifest.json`).
4. Pin the icon to the toolbar to see its color.

To test the alert without waiting for the market, open the popup > **Settings** and widen the range (for example to 60%).

## Settings

From the popup:

- **Range (%)** above the realized price (the zone's upper limit).
- **Manual realized price** in USD (empty = automatic).
- **Notify when leaving the zone**.
- **Miner efficiency** (J/TH, 5–100) and **electricity price** (USD/kWh, 0.005–0.5); empty = default.
- **Notify when the miners' state changes**.

## Data sources

| Data | Source |
| --- | --- |
| Current price | `api.coinbase.com` (fallback: `api.binance.com`) |
| Realized price | `bitcoin-data.com` |
| Difficulty, block reward, next adjustment | `mempool.space` |
| Hash Ribbons, Puell Multiple | `bitcoin-data.com` |

The free bitcoin-data.com API delivers the realized price with about a **7-day delay**. Since it is a slow-moving indicator, the effect is small. The value is cached for 6 hours because of the free API's rate limits, and if the API fails the last saved value is used and automatic checks do not retry for 30 minutes (the **Refresh now** button does). You can also set a manual value in the settings.

Miner data from `mempool.space` is cached for 1 hour and from `bitcoin-data.com` for 6 hours (the free API allows 10 requests per hour in total). If a source fails, its last value is used and it is not retried for 30 minutes. The Puell Multiple lags about 7 days. This section needs the `https://mempool.space/*` host permission.

## Files

- `manifest.json`: extension configuration and permissions.
- `background.js`: service worker with the periodic check, icon and notifications.
- `popup.html` / `popup.js`: popup interface and settings.
- `icons/`: extension and notification icons.

## Disclaimer

Informational tool only. This is not financial advice.
