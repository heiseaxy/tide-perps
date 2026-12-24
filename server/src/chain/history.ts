import { db } from "../data/store.js";
import type { Candle } from "../data/model.js";
import { tide } from "./contract.js";
// Names and daily TVL from DefiLlama, for display only. Trades never use them.
db.exec(
  "CREATE TABLE IF NOT EXISTS protocol(id TEXT PRIMARY KEY, at INTEGER, name TEXT, bars TEXT)",
);
const HOURS_6 = 6 * 3600 * 1000;
const SLUG = /^[a-z0-9.-]{1,48}$/;
async function refresh(id: string) {
  if (!SLUG.test(id)) throw Error(`Invalid slug: ${id}`);
  const response = await fetch(`https://api.llama.fi/protocol/${id}`, {
    signal: AbortSignal.timeout(45000),
    redirect: "error",
  });
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const { name, tvl } = (await response.json()) as {
    name: string;
    tvl: { date: number; totalLiquidityUSD: number }[];
  };
  if (!Array.isArray(tvl)) throw Error("Bad history");
  const all = tvl.slice(-366).map((d) => ({
    time: d.date * 1000,
    v: Math.round(d.totalLiquidityUSD / 100),
  }));
  // A young protocol's record may open with empty days.
  const days = all.slice(all.findLastIndex((d) => !(d.v > 0)) + 1);
  if (days.length < 2) throw Error("Bad history");
  const bars: Candle[] = days.slice(1).map(({ v }, i) => {
    const { time, v: o } = days[i];
    return { time, o, c: v, h: Math.max(o, v), l: Math.min(o, v) };
  });
  db.prepare("INSERT OR REPLACE INTO protocol VALUES(?,?,?,?)").run(
    id,
    Date.now(),
    name,
    JSON.stringify(bars),
  );
}
let busy = false;
/** One at a time: some of these files are over 10 MB. */
export async function refreshHistory() {
  if (busy) return;
  busy = true;
  try {
    const at = db.prepare("SELECT at FROM protocol WHERE id=?");
    for (const { slug } of (await tide().state()).result.markets)
      if (Date.now() - Number(at.get(slug)?.at ?? 0) >= HOURS_6)
        await refresh(slug).catch((e) =>
          console.warn("TVL history unavailable", slug, String(e)),
        );
  } catch (e) {
    console.warn("Market list unavailable", String(e));
  }
  busy = false;
}
export const protocols = () =>
  Object.fromEntries(
    db
      .prepare("SELECT id, name, bars FROM protocol")
      .all()
      .map((r) => [
        String(r.id),
        {
          name: String(r.name),
          bars: JSON.parse(String(r.bars)) as Candle[],
        },
      ]),
  );
