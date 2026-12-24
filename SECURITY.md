# Tide: Security Audit Notes (2026-12-24)

**Status:** Testnet only (`CB63VHBHPIWOEF33657ZDZ4JJZOVDWY6J5SLFNL37K46OLVFLTWKVCWX`). No outside audit yet.

## Manual audit findings

### Exchange contract (`contracts/soroban/perps/src/lib.rs`)
- **Solid:**
  - `deposit`, `withdraw`, `open`, `close`, `liquidate`, `fund`, `defund`, `add_market`, `set_halted`, `set_paused`, `set_feeder`, `propose_admin`, `accept_admin` all enforce `require_auth()` on the right role.
  - `withdraw` always works even when paused or when the feed is down.
  - `profit()` cannot overflow `i128` (`size(p) <= 5e11`, `change <= 1e10`, product `<= 5e21`).
  - `set_marks()` rejects stale/huge moves (`MAX_STEP_BPS = 10%`, `MIN_GAP = 240s`, `MAX_MARK = $1T`).
  - Pool solvency invariant holds: `reserved` reserves max possible win (`margin * leverage`) on `open`.
- **Minor improvements before Mainnet (not changed yet to keep Testnet deployment intact):**
  - Emit events on `set_feeder`, `propose_admin`, `accept_admin`, `set_paused`, `set_halted` so off-chain monitoring catches role/state changes.
  - In `close()`, move the `PriceMoved` check above `settle()` for readability (behavior is unchanged because Soroban reverts on panic).
  - In `__constructor`, consider asserting `admin != feeder`.
  - Add a **multi-sig / hardware wallet** as `admin` before Mainnet.

### Server & keeper (`server/src/`)
- **Fixed on 2026-12-24:**
  - Added security headers in `index.ts`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
  - Added `GET /api/health` for hosting health checks.
  - Added a per-IP rate limit (60 req/min) on `GET /api/history/:user` so strangers cannot spam Soroban RPC `sync()`.
  - Added slug allowlist (`/^[a-z0-9.-]{1,48}$/`) in `keeper.ts` and `history.ts` before fetching DefiLlama URLs, plus `redirect: "error"` and `Array.isArray(tvl)` validation in `history.ts`.
  - Guarded `plan()` in `keeper.ts` against an empty market list (`Math.max()` returning `-Infinity`).
- **Known limitation on free hosting:**
  - The rate limit counts per visitor behind a proxy on the same machine (Caddy): `trust proxy` is `loopback`. On Render it uses Cloudflare's `CF-Connecting-IP`. On another platform (Fly/Railway), set `trust proxy` in `index.ts` to match it, or all visitors share one bucket.
  - Keep `FEEDER_SECRET` in host env vars only, never in git or client code.

## Automated scans
- `Bandit` (Python): **0 findings**.
- `npm audit` (`package-lock.json`): run once outside sandbox/with network:
  ```sh
  cd Projects/Tide/tide-perps && npm audit --omit=dev
  ```

## Before Mainnet
- [ ] Move `admin` role to a hardware wallet or multisig.
- [ ] Run `npm audit --omit=dev` and resolve any high/critical issues.
- [ ] Add admin/feeder events + `admin != feeder` check and get an outside Soroban audit.
- [ ] Extend contract storage rent before **~Jan 5** (Testnet) and automate rent extension on Mainnet.
- [ ] Use a dedicated RPC provider (not public Testnet/Mainnet rate limits).
