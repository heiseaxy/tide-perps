# Verification · December 22, 2026

Node v24.22.3 / npm 11.19.1. Commands below run at the project root unless noted. No external transaction was submitted.

| Command | Result |
| --- | --- |
| `npm run install:all` | Passed. Fresh install of root and three workspaces (275 packages added). Installed outside the workspace and linked for development due to a workspace file count limit. |
| `npm ci && npm audit` | Passed in a second clean copy with the lockfile and no generated folders: 0 vulnerabilities reported. A semver override addressed two initial moderate findings. npm warns about deprecated `@stellar/freighter-api` and the esbuild install script. |
| `npm run seed` | Demo template ready: lido, aave, morpho, uniswap, ethena. |
| `npm run contract` | WABT validation, WebAssembly compilation and Stellar SDK spec/export checks passed. 910 bytes; SHA-256 `0d079c7fe01a03690ebbe0519561738f5e65e0c3a2be460379fffac4c756e0e3`. |
| `npm run build` | Passed in clean copy: contract build, server `tsc`, client `tsc --noEmit` and Vite production build. Earlier union type errors and missing Fontsource CSS paths were fixed. Both local fonts emitted as WOFF2. |
| `VITE_CONTRACT_ID=BUILD_ONLY npm run build -w client -- --outDir /tmp/tide-chain-bundle` | Optional integration bundle compiled with a non-address build flag. Vite warned about a large lazy Stellar chunk. Does not establish network behavior. |
| `npm test` | 9 passed, 0 failed. WASM quote, ABI, mocked host lifecycle, permissions, edge cases, long/short P&L, margin liquidation, validation, revision conflicts, session isolation, server restart, saved data and mocked feed transport. Unsupported TVL and HTTP 429 log lines come from deliberate negative tests. |
| `npm run dev` | Express and Vite started on loopback. Dev servers stopped after verification. |
| `npm run test:ui` while dev runs | 1 passed, 0 failed. Built React bundle in jsdom with mocked dialog/layout APIs, real localhost API via Vite: open long, raise TVL, close, review history, choose saved feed, change market, open short, inspect portfolio. This is not a visual or real-wallet test. |
| `bash tests/smoke.sh` while dev runs | Curl checked `/api/health`, HTML and proxied health, session, state, orders, move and close. Health returned `{"ok":true,"engine":"soroban-wasm-local"}`. Seed had 5 markets and 2 positions. Lido at 1,235,000 ticks, 10,000 cents long, +500 bps → 1,296,750 ticks. Close realized +500 cents; free cents went 950000 → 940000 → 950500. |

## External checks and limits

- The last `POST /api/feed` in the smoke script is a separate external probe. **Failed** from Node: `Snapshot unavailable lido fetch failed`. The API returned `DefiLlama unavailable. Mark unchanged. Retry after a minute.` The web reader did return numeric USD responses for all five slugs; those are saved separately in `server/src/data/observations.ts`. Real-time refresh is not verified. No silent fallback.
- No funded Testnet identity supplied; no Stellar CLI deployment, host acceptance, wallet signature, or transaction confirmation tested. WASM execution and SDK decoding passed locally with mocked ledger imports.
- Perp City was opened and captured for layout reference. Attempts to open the local client in the remote browser were refused before navigation (`session ... is still ending`). No screenshot or browser layout verification of the prototype. Test desktop and mobile in a real browser before presenting.
