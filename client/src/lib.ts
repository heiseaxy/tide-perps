import type { Market, Desk, SymbolId } from "../../server/src/data/model";
export type {
  Market,
  Desk,
  Candle,
  Side,
  SymbolId,
  Position,
  Fill,
} from "../../server/src/data/model";
export const symbols: SymbolId[] = [
  "lido",
  "aave",
  "morpho",
  "uniswap",
  "ethena",
];
export const usd = (n: number) =>
  "$" +
  (n / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const signed = (n: number) =>
  (n < 0 ? "−" : n > 0 ? "+" : "") + usd(Math.abs(n));
export const tvl = (n: number, d = 2) =>
  n >= 1e7
    ? "$" + (n / 1e7).toFixed(d) + "B"
    : n >= 1e4
      ? "$" + (n / 1e4).toFixed(d) + "M"
      : "$" + (n * 100).toLocaleString("en-US");
export const percent = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";
export const color = (n: number) => (n < 0 ? "down" : n > 0 ? "up" : "");
export function stats(m: Market) {
  const bars = m.bars.slice(-30);
  // Change since the day began (UTC). Highs and lows cover the last 30 days.
  const from = bars.at(-1)!.o;
  return {
    delta: (m.mark / from - 1) * 100,
    high: Math.max(...bars.map((b) => b.h)),
    low: Math.min(...bars.map((b) => b.l)),
  };
}
export function account(d: Desk) {
  const margin = d.positions.reduce((sum, p) => sum + p.margin, 0),
    unrealized = d.positions.reduce((s, p) => s + p.pnl, 0),
    realized = d.history.reduce((s, p) => s + p.pnl, 0);
  return {
    margin,
    unrealized,
    realized,
    equity: d.available + margin + unrealized,
  };
}
const apiBase = import.meta.env.VITE_API_BASE || "/api";
export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(apiBase + path, {
    signal: AbortSignal.timeout(12000),
  });
  const json = await response.json();
  if (!response.ok)
    throw Error(json.error?.message || "Unable to reach the server.");
  return json;
}
/** Where the contract starts allowing liquidation: 90% of the margin lost. */
export const liquidation = (entry: number, long: boolean, leverage: number) =>
  entry * (1 + ((long ? -1 : 1) * 0.9) / leverage);
export type Act = (
  path: string,
  data: object,
  message: string,
  done?: () => void,
) => void;
