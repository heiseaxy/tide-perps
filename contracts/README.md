# Tide on Stellar Testnet

**Not deployed by this build.** This paper contract is not audited. No assets, deposits or token transfers. Anyone can choose their own inputs, so its P&L is not evidence of financial performance. Never use a Mainnet identity.

## Build and test locally

From the project root after `npm run install:all`:

```sh
npm run contract
npm test
```

`contracts/tide.wat` targets Soroban directly. `scripts/compile.mjs` uses WABT and `@stellar/stellar-sdk` 17.5.0, appends `contractenvmetav0` (protocol 23, pre-release 0) and `contractspecv0`, loads the module and checks exports with `contract.Spec.fromWasm`. The result is `contracts/tide.wasm`. No Rust or Solidity toolchain is required. Tests exercise the actual module with mock host auth/storage, not the Stellar host validator.

## Optional deployment (your own environment)

Install the Stellar CLI following the [Stellar developer instructions](https://developers.stellar.org/). Use only a new, disposable **Testnet** identity. Funding via Friendbot is available through the CLI or [Stellar Lab](https://lab.stellar.org/) ([faucet walkthrough](https://developers.stellar.org/docs/tools/lab/account)). For macOS/Linux from the project root:

```sh
npm run contract
stellar keys generate tide-demo --network testnet --fund --secure-store
STELLAR_IDENTITY=tide-demo npm run deploy -w contracts
```

The last line invokes `stellar contract deploy --network testnet --source-account tide-demo --wasm tide.wasm` inside `contracts/`. `STELLAR_IDENTITY` is the alias only. If you already created a funded Testnet identity, skip generation and substitute its alias. For systems without secure-store support, configure a local test-only CLI identity according to [Stellar's deployment guide](https://developers.stellar.org/docs/build/smart-contracts/getting-started/deploy-to-testnet). Never paste a wallet secret into this application.

Set `VITE_CONTRACT_ID` in `client/.env` to the contract ID returned by deployment, then restart `npm run dev`. No public ID or secret is assumed. The client uses `Networks.TESTNET` and `https://soroban-testnet.stellar.org` via Stellar JS SDK. Use a separately funded Testnet account in Freighter. Select **Separate Testnet order** in the ticket, connect, inspect the amount and sign. After a confirmed open, dismiss the dialog and adjust the desk's TVL. Open **Stellar Testnet** in the header, check the position, and sign a close. The network receipt and P&L are shown after confirmation; if pending, recheck before retrying. Extension calls use the [Freighter signing API](https://docs.freighter.app/extension-freighter-api/signing). The SDK adapter has a deprecated-package notice; migrate before relying on it long term.

## ABI

- `quote(entry:u32,margin:u32,flags:u32,exit:u32) -> i32`: deterministic cents P&L, used locally. `open(owner:Address,entry:u32,margin:u32,flags:u32) -> u64`: require owner auth, refuse duplicates, persist a packed paper position. `position(owner:Address) -> u64`: zero if absent. `close(owner:Address,exit:u32) -> i32`: require auth, compute, remove and return signed cents. No account balance or continuous liquidation process on Testnet.
- Packed u64, least significant first: 29 bits entry (1–536870911 ticks of $100), 20 bits margin (100–1000000 cents), then 7 bits flags. Flags = `16 * marketIndex + (short ? 8 : 0) + leverage`. Market order: Lido, Aave, Morpho, Uniswap, Ethena. Leverage 1–5. The SDK decodes the u64 payload, not the internal Val tag.
- One position per address across all markets. The contract does not enforce a price source or synchronize with local SQLite. Do not switch the desk feed while testing a position. Expired ledger entries, network resets and restoration are not handled by this prototype.

References: [guest ABI](https://github.com/stellar/rs-soroban-env/blob/main/docs/GUEST_INTERFACE.md), [WASM metadata](https://developers.stellar.org/docs/tools/sdks/build-your-own), [transaction lifecycle](https://developers.stellar.org/docs/build/guides/transactions/invoke-contract-tx-sdk).
