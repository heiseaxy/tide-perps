import { db } from "../data/store.js";
import { symbols, type Candle, type SymbolId } from "../data/model.js";
// Daily TVL history from DefiLlama, for charts only. Trades never use it.
db.exec(
  "CREATE TABLE IF NOT EXISTS tvl_history(id TEXT PRIMARY KEY, at INTEGER, bars TEXT)",
);
const HOURS_6 = 6 * 3600 * 1000;
async function refresh(id: SymbolId) {
  const response = await fetch(`https://api.llama.fi/protocol/${id}`, {
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const { tvl } = (await response.json()) as {
    tvl: { date: number; totalLiquidityUSD: number }[];
  };
  const days = tvl.slice(-366).map((d) => ({
    time: d.date * 1000,
    v: Math.round(d.totalLiquidityUSD / 100),
  }));
  if (days.length < 2 || days.some((d) => !(d.v > 0)))
    throw Error("Bad history");
  const bars: Candle[] = days.slice(1).map(({ v }, i) => {
    const { time, v: o } = days[i];
    return { time, o, c: v, h: Math.max(o, v), l: Math.min(o, v) };
  });
  db.prepare("INSERT OR REPLACE INTO tvl_history VALUES(?,?,?)").run(
    id,
    Date.now(),
    JSON.stringify(bars),
  );
}
const cached = (id: SymbolId) =>
  db.prepare("SELECT at, bars FROM tvl_history WHERE id=?").get(id);
let busy = false;
/** One at a time: some of these files are over 10 MB. */
export async function refreshHistory() {
  if (busy) return;
  busy = true;
  for (const id of symbols)
    if (Date.now() - Number(cached(id)?.at ?? 0) >= HOURS_6)
      await refresh(id).catch((e) =>
        console.warn("TVL history unavailable", id, String(e)),
      );
  busy = false;
}
export const history = () =>
  symbols.map((id) => JSON.parse(String(cached(id)?.bars ?? "[]")) as Candle[]);
