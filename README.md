# Tide

Trade the change in any DeFi protocol's **total value locked (TVL)** — long or short, 1–5× leverage, no expiry. Built on **Stellar Soroban (Testnet)**.

**Try it: [tide-perps.onrender.com](https://tide-perps.onrender.com)** · X: [@tide_perps](https://x.com/tide_perps)

## Features
- **Open market list:** add any protocol by its DefiLlama slug (up to 50 markets) from Admin controls.
- **On-chain exchange:** trader balances, positions, pool solvency reserves, TVL marks, and liquidations enforced by Soroban.
- **Next-TVL fills:** orders open and close at the first TVL read after they are placed, usually within two minutes, so nobody can trade at a stale number.
- **Take profit and stop loss**, stored in the contract and filled by the keeper (or anyone).
- **Open interest caps, funding and fees:** each market's long/short gap is capped; the larger side pays the smaller up to 0.02% an hour; 0.05% of size to open and to close goes to the pool.
- **Live keeper:** posts DefiLlama TVL when it changes, when an order waits and at least every 12 minutes (5% step cap), fills orders and liquidates positions at 90% loss.
- **Wallets supported:** Varial (Freighter), MetaMask, xBull, Albedo, Hana.
- **Technical paper:** built into the app at `#/paper` (`client/src/Paper.tsx`).

## Quick start
Requires **Node.js 24+**.

```sh
npm ci --ignore-scripts
npm run dev        # http://127.0.0.1:5173
```

`npm run dev` starts the Vite client, Express API, and TVL keeper together.

## Hosting (single process)
```sh
npm run build
npm start
```

| Environment variable | Purpose |
| --- | --- |
| `HOST` | Bind address (`0.0.0.0` in production, defaults to `127.0.0.1`) |
| `PORT` | Server port (defaults to `4100`) |
| `FEEDER_SECRET` | Stellar secret key for the TVL keeper & liquidator |
| `DB_PATH` | Optional SQLite path for event history & chart cache |

Health check endpoint: `GET /api/health`. For uptime alerts, monitor `GET /api/health/keeper`: it returns 503 when no TVL has reached the contract for 20 minutes.

> Only run one instance per `FEEDER_SECRET`. Trading pauses automatically on any market whose TVL is older than 30 minutes; withdrawals always remain open.

## Repository layout

| Path | Description |
| --- | --- |
| `contracts/soroban/perps` | Exchange contract (balances, positions, pool, marks, liquidation) |
| `contracts/soroban/tusd` | Tide Test Dollar (`tUSD`) with daily $10,000 Testnet faucet |
| `contracts/spec.json`, `deployment.json` | Public contract IDs and generated specs |
| `client/` | React/Vite trading desk, home page, admin controls, and `#/paper` |
| `server/` | Express API, event indexer (SQLite), DefiLlama chart cache, and keeper |
| `brand/` | Procedural WebGL desert artwork generator (`scene.glsl`) |
| `tests/` | Keeper unit tests, UI tests, and end-to-end Testnet tests |

## Tests

```sh
npm test               # Keeper logic & liquidation rules
npm run test:contract  # Soroban contract unit & invariant tests
npm run test:ui        # Browser checks (requires npm run dev)
npm run test:testnet   # Full Testnet wallet flow (requires npm run dev)
```

## Security & contracts
- See [SECURITY.md](SECURITY.md) for audit notes and pre-Mainnet checklist.
- See [contracts/README.md](contracts/README.md) for deployment and storage rent extension.
- **Testnet only — not externally audited.**

## Licence
[MIT](LICENSE)
