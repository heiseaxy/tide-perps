# Security

Testnet only. **Not audited.** Don't point it at Mainnet or real money.

## Who can do what

- **A trader's balance and margin:** only that trader's signature can deposit, withdraw, open or close.
- **Admin key** (`tide-admin`, Mac keychain): can pause new trades, take *unreserved* pool money and choose the feeder. By choosing the feeder it controls prices, so it must be trusted.
- **Feeder key** (`server/.env`): sets TVL, within 10% per update and 4 minutes between updates. A stolen feeder key could walk the price and win from the pool, or get traders liquidated. The admin can pause and replace it.
- **The site and server** never see a wallet's secret key. The server only supplies charts and history; balances and positions come from the contract.

## Known limits

1. **One price source.** TVL comes from DefiLlama through one feeder. It is authorised and rate-limited, not independently verified.
2. **Traders can see TVL before it is posted.** Someone watching DefiLlama can trade in the minutes before an update and win from the pool. Real money needs orders that fill at the *next* update, or a fee large enough to cover this.
3. **TVL can be moved** by large deposits or by DefiLlama changing its method. Real money needs position limits per market based on that cost.
4. **The pool has no shares.** Anyone can add money, but only the admin can take it out. There is no return for outside liquidity providers.
5. **If the feed stops:** no trades after 30 minutes. After 24 hours, traders may close at the last posted value. Withdrawals of free balance always work.
6. **The keeper finds positions from contract events**, which the network keeps for about a week. If it is off longer than that, older positions may be missed. Anyone can still call `liquidate`.
7. **The wallet kit** lists many dependencies (WalletConnect, NEAR, Solana) that `npm audit` flags. The site does not import those modules.

## Before real money

Outside audit; order fills at the next update; more than one independent feeder; per-market limits; admin on a hardware or multisig wallet; real USDC instead of tUSD; legal advice on offering leveraged products.
