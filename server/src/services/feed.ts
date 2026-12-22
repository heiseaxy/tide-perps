import type { SymbolId } from "../data/model.js";
import { Problem } from "../data/store.js";
type Sample = { mark: number; asOf: number };
const cache = new Map<SymbolId, { until: number; result: Promise<Sample> }>();
export function sample(id: SymbolId) {
  const hit = cache.get(id);
  if (hit && Date.now() < hit.until) return hit.result;
  const result = (async () => {
    try {
      const response = await fetch(`https://api.llama.fi/tvl/${id}`, {
        signal: AbortSignal.timeout(6500),
        redirect: "error",
      });
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      const usd: unknown = await response.json();
      if (
        typeof usd !== "number" ||
        !Number.isFinite(usd) ||
        usd < 100 ||
        usd > 53687091100
      )
        throw Error("Unsupported TVL");
      return { mark: Math.round(usd / 100), asOf: Date.now() };
    } catch (e) {
      console.warn(
        "Snapshot unavailable",
        id,
        e instanceof Error ? e.message : "",
      );
      throw new Problem(
        503,
        "DefiLlama unavailable. Mark unchanged. Retry after a minute.",
      );
    }
  })();
  cache.set(id, { until: Date.now() + 60000, result });
  return result;
}
