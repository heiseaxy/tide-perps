# Tide

Trade the change in a protocol's **total value locked (TVL)**, not the price of its token. Long or short, 1–5×, no expiry. Runs on **Stellar Testnet** with free test money. No real funds.

## Start

Node 24 or newer.

```sh
npm ci --ignore-scripts
npm run dev        # http://127.0.0.1:5173
```

`npm run dev` starts the site, a small server, and the keeper that posts TVL to the contract. **Trading needs the keeper running:** if no TVL is posted for 30 minutes, the contract stops trades until the next post. Withdrawals always work.

## Using it

Connect a wallet, activate the account (free test XLM), collect $10,000 test dollars, deposit, trade. Each action is one signature. Wallets offered: Varial (the new name of Freighter), MetaMask, xBull, Albedo, Hana. The chart marks each open position's entry and liquidation TVL.

The contract's admin sees **Admin controls** in the wallet menu: pool money, pause, and handing the role to another wallet, which must accept it.

## How it fits together

| Part | What it does |
| --- | --- |
| `contracts/soroban/perps` | The exchange: balances, positions, pool, TVL marks, liquidation |
| `contracts/soroban/tusd` | Tide Test Dollar with a daily $10,000 faucet |
| `deployment.json`, `contracts/spec.json` | Public contract IDs and interfaces, written by the deploy script |
| `client/src/chain.ts`, `wallet.ts` | The browser reads and signs straight against the contract |
| `server/src/chain/keeper.ts` | Posts DefiLlama TVL and liquidates |
| `server/src/chain/index.ts`, `history.ts` | Copies contract events for trade history; daily TVL for charts |
| `contracts/tide.wat` | The original quote engine, kept with its old local API (`server/src/routes/api.ts`); the site no longer uses either |

## Rules

- P&L = margin × leverage × TVL change since entry, rounded down to a cent.
- A loss stops at the margin. A win stops at the position size, which the pool sets aside when the position opens.
- A position can be liquidated once it has lost 90% of its margin. The trader keeps what is left, less up to 1% of the margin for the liquidator.
- Orders carry a limit 1% from the price shown. The contract refuses anything worse.
- Margin $1–$10,000, 10 open positions per account. No trading fees or funding.

## TVL feed

The keeper reads `api.llama.fi/tvl/{protocol}` every 5 minutes. It posts when a value changes, and at least every 12 minutes. A jump above 10% must appear in two readings in a row, and the contract accepts at most 10% per update, at least 4 minutes apart. Each read is tried four times. If any protocol still fails, nothing is posted and it tries again 30 seconds later; liquidation checks carry on.

## Tests

| Command | Covers |
| --- | --- |
| `npm run test:contract` | Contract rules, permissions, 600 random actions with the books checked each time |
| `npm test` | Original local engine and API, feed and keeper logic |
| `npm run test:ui` | What a visitor sees, in Chrome (needs `npm run dev`) |
| `npm run test:testnet` | The full wallet journey with real Testnet transactions (needs `npm run dev`) |
| `node tests/liquidation.mjs` | A real liquidation by the keeper on a throwaway contract, about 9 minutes |

See [SECURITY.md](SECURITY.md) for what is trusted and what must change before real money, and [contracts/README.md](contracts/README.md) for deploying.
