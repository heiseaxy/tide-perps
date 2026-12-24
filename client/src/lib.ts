import { fee, type Market, type Desk } from "../../server/src/data/model";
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
    waiting = d.orders.reduce(
      (sum, o) => sum + o.margin + fee(o.margin * o.leverage),
      0,
    ),
    unrealized = d.positions.reduce((s, p) => s + p.pnl, 0),
    realized = d.history.reduce((s, p) => s + p.pnl, 0);
  return {
    margin,
    unrealized,
    realized,
    waiting,
    equity: d.available + waiting + margin + unrealized,
  };
}
/** A typed dollar amount in cents, or 0 if it is not one. */
export const cents = (text: string) =>
  /^\d+(\.\d{0,2})?$/.test(text) ? Math.round(Number(text) * 100) : 0;
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** Where the contract starts allowing liquidation: 90% of the margin lost, funding included. */
export const liquidation = (
  entry: number,
  long: boolean,
  leverage: number,
  paid = 0, // funding so far, as a share of the margin
) => entry * (1 + ((long ? -1 : 1) * (0.9 - paid)) / leverage);
/** A mark `percent` away from another: up for a long's profit or a short's loss. */
export const away = (mark: number, up: boolean, percent: number) =>
  Math.round(mark * (1 + ((up ? 1 : -1) * percent) / 100));
/** $1.2M, $340K, $56 */
export const compact = (cents: number) =>
  "$" +
  (cents / 100).toLocaleString("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
/** A funding rate, signed for one side. */
export const rate = (perHour: number) =>
  (perHour > 0 ? "+" : perHour < 0 ? "−" : "") +
  Math.abs(perHour * 100).toFixed(4) +
  "%";
