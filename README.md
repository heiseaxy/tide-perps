# Tide Perps

Trade the change in a protocol’s **USD total value locked**, not the price of its token. No expiry. No real funds. This is a local, single-user paper desk with an optional, independent Stellar Testnet contract playground, not an exchange.

## Start

Use Node **24** and npm. From the project folder:

```sh
npm run install:all
npm run seed
npm run dev
```

Open **http://127.0.0.1:5173/**. No `.env`, key, login, wallet extension or live feed is required. npm workspaces install the client, server and contract tools together. `dev` recompiles the contract and runs both services. `seed` is idempotent; the API also creates starter wallets without it.

**Demo credentials:** none. Each browser gets a local demo session automatically. The bearer token is in localStorage and only its digest is in SQLite. Keep the same browser and host to return to that wallet. The Demo wallet menu lets you start over; old sessions cannot be recovered from the UI. Use only on localhost.

## Judge walkthrough

1. Start on Lido with **$123.50M fictional TVL**, $100 margin and 1×. The wallet starts with $9,500 free plus $500 reserved by two example positions, before their P&L.
2. Click **Open long**. Under the chart, leave **Move TVL** at 5%, then click **Up**. The new Lido position shows **+$5**. Close and confirm to see the realized result in Trade history. In another fresh wallet try a short on the same move for **−$5**.
3. Change the percentage before placing an order to see the two possible outcomes. Select a different protocol in Markets or the ticker. Switch candles/line and range, or inspect an individual candle. The histogram measures absolute TVL movement, not trade volume.
4. With no open paper position for that market, open **Simulated feed**. Choose **Simulate from saved TVL** to start from a real saved value and apply fictional changes. **Fetch DefiLlama snapshot** instead requests a fresh sample. Use Refresh to check again. Open the Portfolio to see the aggregate wallet.

### Pricing rules

Notional = margin × leverage (1–5×). Long P&L = notional × (exit − entry) / entry; shorts negate it. Margin is $1–$10,000 per order. The WASM uses $100 TVL ticks and integer cents, truncating P&L toward zero. Losses stop at the isolated margin; gains cap at 1,000× margin. A local update at or beyond total margin loss closes the position. At 1× a long would require TVL to reach zero, outside the positive mark range. Compact labels and liquidation thresholds are approximate. There are no funding payments, fees, order book, slippage or partial closes. Counterparty liquidity is fictional.

### Data provenance

- **Simulated** is the default. Deterministic fictional hourly candles, not an API response. Moves change the last candle and revalue only this browser wallet. Market changes are for the last simulated day.
- **Saved TVL** uses one USD reading per protocol from the [DefiLlama free API](https://github.com/DefiLlama/api-docs/blob/main/defillama-openapi-free.json), fetched December 22, 2026. Raw values are in `server/src/data/observations.ts`. The endpoint does not provide observation timestamps. Subsequent changes are hypothetical; chart times are local sample times displayed in UTC.
- **Snapshot** uses server-side `GET https://api.llama.fi/tvl/{slug}` with no key. A scalar is expected. The public host is rate limited; no fixed free quota assumed. Requests share a 60-second cache, including failures. Refresh is manual and may return the same value. Marks are not streamed or independently verified. If unavailable, there is an explicit error, no automatic substitution and no change in mark. Fills can use stale observations. For both sample modes, change is from the first retained sample. A feed change replaces that market's chart; close its paper trades first.

## Code & configuration

- `client/src`: React, TypeScript, Vite, Tailwind, Router, TanStack Query, custom SVG chart. Fonts and icons are bundled locally. `Trade.tsx` contains the order ticket and feed controls; `Testnet.tsx` and `stellar.ts` are the optional wallet flow.
- `server/src`: Express routes → pricing and feed services → SQLite wallet repository. `GET /api/health`, `POST /api/session`, authenticated `GET /api/state` and `POST /api/{orders,move,close,feed}`. Send `Authorization: Bearer <demo token>`. Writes require the current state revision; a stale request returns 409. See `tests/smoke.sh`. Errors have shape `{error:{message}}`.
- `contracts/`: Stellar Soroban WASM, built from WAT with Stellar JS SDK XDR metadata rather than EVM tooling. The local API executes **the same quote bytecode** on open positions and exits. SQLite, not Stellar, holds local state. See [contract setup](contracts/README.md) for separate Testnet actions. No contract ID is included.
- Node 24 supports the chosen Stellar SDK and `node:sqlite` without external native compilation. The application uses a demo session instead of a real wallet login. Only Testnet operations require an extension signature.

Copy a package’s `.env.example` to `.env` only when changing defaults. `server`: `PORT` (4100), `DB_PATH` (`tide.sqlite` relative to server), `CLIENT_ORIGIN` (localhost:5173 for direct CORS). Vite proxies `/api` to 127.0.0.1:4100. For other ports set `VITE_API_BASE` in `client/.env` to the new absolute API base ending in `/api` and set `CLIENT_ORIGIN` to the exact browser origin. Optional `VITE_CONTRACT_ID` (client) and `STELLAR_IDENTITY` (contracts, CLI alias only) are for Testnet. Never put secrets in the project.

## Checks & limits

`npm run build` compiles the contract, server and client. `npm test` runs isolated contract, feed and API tests. With `npm run dev` active and the build complete, run `npm run test:ui` in a second terminal; it exercises the built React client through the local proxy in jsdom. See [verification](VERIFICATION.md) for outcomes.

Not production-ready: caller-supplied Testnet marks are untrusted, the two ledgers do not sync, and there is no keeper, asset custody or recovery. Next: validate the contract and signing flow on Testnet, add an authenticated oracle with freshness limits, and reconcile Testnet positions and liquidation events with the UI. Keep funds simulated.
