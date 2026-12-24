# Contracts

Rust, `soroban-sdk` 30. Needs `rustup target add wasm32v1-none` and the Stellar CLI (`brew install stellar-cli`).

```sh
npm run test:contract     # from the project root
npm run deploy            # a fresh Testnet exchange with an empty history
```

The deploy script creates the `tide-admin` key in the system keychain and the feeder key in `server/.env` (git-ignored) if they don't exist. It then deploys the exchange (and tUSD, if `deployment.json` names none), lists the first markets, puts $2,000,000 of test money in the pool, and writes `deployment.json` and `contracts/spec.json`. Restart `npm run dev` afterwards. **Deploying again starts over:** balances stay in the old contract.

## Exchange functions

| Who | Functions |
| --- | --- |
| Trader (signs) | `deposit`, `withdraw`, `open`, `close`, `cancel`, `set_exits` |
| Anyone | `fill` (an order, a close or an exit, once a newer TVL is in), `liquidate`, `fund`, `state`, `account` |
| Feeder | `set_marks` |
| Admin | `add_market` (a DefiLlama slug), `set_halted` (one market), `defund` (unreserved pool money only), `set_paused`, `set_feeder`, `propose_admin`; the new admin then calls `accept_admin` |

There is no upgrade function. Pausing stops deposits and new positions, never closing or withdrawing.

## Storage rent

Testnet rent is high (about 65 test XLM per KB per week on 22 Dec 2026), so calls never extend storage. Entries unused for about a week are archived and restored by the next call that needs them, which pays for it. If the contract code itself is archived, that call costs hundreds of test XLM. To prevent it, extend all four entries every two weeks (17,280 ledgers is about a day). The exchange was extended on 24 Dec 2026 to about 7 Jan 2027, tUSD on 22 Dec to about 5 Jan.

```sh
stellar contract extend --network testnet --source-account tide-admin --id <contract> --durability persistent --ledgers-to-extend 241920
stellar contract extend --network testnet --source-account tide-admin --wasm-hash <hash> --durability persistent --ledgers-to-extend 241920
```

Run both for the exchange and for tUSD. `stellar contract info hash --network testnet --id <contract>` prints the hash.
