import type { SymbolId } from "./model.js";
// Single raw USD observations fetched from https://api.llama.fi/tvl/{id}
// on 2026-12-22. The scalar response supplies no as-of timestamp.
export const observedUSD: Record<SymbolId, number> = {
  lido: 14059649803.150507,
  aave: 14002771284.37975,
  morpho: 8664764980.053717,
  uniswap: 2571256649.1531787,
  ethena: 5302627068.98158,
};
