import type { Market, Desk } from "../../server/src/data/model";
export * from "../../server/src/data/model";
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
/** A typed dollar amount in cents, or 0 if it is not one. */
export const cents = (text: string) =>
  /^\d+(\.\d{0,2})?$/.test(text) ? Math.round(Number(text) * 100) : 0;
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** Where the contract starts allowing liquidation: 90% of the margin lost. */
export const liquidation = (entry: number, long: boolean, leverage: number) =>
  entry * (1 + ((long ? -1 : 1) * 0.9) / leverage);
