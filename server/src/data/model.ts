export type Side = "long" | "short";
export type Candle = {
  time: number;
  o: number;
  h: number;
  l: number;
  c: number;
};
export type Market = {
  /** DefiLlama's slug. */
  id: string;
  /** Its number in the contract. */
  index: number;
  name: string;
  mark: number;
  /** When the mark was posted (ms). */
  at: number;
  stale: boolean;
  halted: boolean;
  /** Catching up with a jump: orders wait. */
  moving: boolean;
  /** Open interest in cents. */
  long: number;
  short: number;
  /** The largest gap between long and short, in cents. */
  gap: number;
  /** Share of position size a long pays per hour; negative if shorts pay. */
  funding: number;
  bars: Candle[];
};
export type Position = {
  id: string;
  market: string;
  side: Side;
  margin: number;
  leverage: number;
  entry: number;
  opened: number;
  /** After funding. In history, after fees too. */
  pnl: number;
};
export type Open = Position & {
  /** Paid so far, in cents; negative if earned. */
  funding: number;
  /** Exit marks; 0 means none. */
  take: number;
  stop: number;
  closing: boolean;
};
/** Waiting for the next TVL. */
export type Order = {
  id: string;
  market: string;
  side: Side;
  margin: number;
  leverage: number;
};
export type Fill = Position & {
  exit: number;
  closed: number;
  reason: string;
  /** The contract's error number, for an order that did not open. */
  code?: number;
  tx: string;
};
export type Desk = {
  available: number;
  markets: Market[];
  orders: Order[];
  positions: Open[];
  history: Fill[];
};
/** A market and a position as the contract returns them. */
export type ChainMarket = {
  slug: string;
  mark: bigint;
  at: bigint;
  moving: boolean;
  long: bigint;
  short: bigint;
  index: bigint;
  funded: bigint;
  halted: boolean;
};
export type ChainOrder = {
  id: number;
  market: number;
  long: boolean;
  margin: bigint;
  leverage: number;
  placed: bigint;
};
export type ChainPosition = {
  id: number;
  market: number;
  long: boolean;
  margin: bigint;
  leverage: number;
  entry: bigint;
  opened: bigint;
  index: bigint;
  take: bigint;
  stop: bigint;
  closing: boolean;
  since: bigint;
};
// ---- the contract's arithmetic, for display and for the keeper's decisions ----
export const UNIT = 100000n; // token units (7 decimals) per cent
export const MAX_AGE = 30 * 60; // seconds
const SCALE = 10n ** 18n,
  MAX_FUNDING = SCALE / 5000n;
const big = (a: bigint, b: bigint) => (a > b ? a : b),
  small = (a: bigint, b: bigint) => (a < b ? a : b);
const floor = (a: bigint, b: bigint) =>
  a / b - (a < 0n && a % b !== 0n ? 1n : 0n);
/** One side's fee in cents: 0.05% of the size, rounded up. */
export const fee = (size: number) => Math.ceil((size * 5) / 10000);
export const maxGap = (pool: bigint, m: ChainMarket) =>
  small(pool / 10n, m.mark * UNIT * 100n);
/** What a long pays per hour and unit of size, in SCALEths. */
const rate = (pool: bigint, m: ChainMarket) => {
  const cap = big(maxGap(pool, m), 1n);
  return (MAX_FUNDING * big(-cap, small(cap, m.long - m.short))) / cap;
};
export const hourly = (pool: bigint, m: ChainMarket) =>
  Number(rate(pool, m)) / Number(SCALE);
/** The funding index at a time in seconds. */
export function indexAt(pool: bigint, m: ChainMarket, now: number) {
  const until = small(BigInt(Math.floor(now)), m.at + BigInt(MAX_AGE));
  return m.index + (rate(pool, m) * big(0n, until - m.funded)) / 3600n;
}
const paid = (p: ChainPosition, index: bigint) =>
  -floor(
    -p.margin * BigInt(p.leverage) * (index - p.index) * (p.long ? 1n : -1n),
    SCALE,
  );
/** P&L after funding, and the funding itself, in cents. */
export function profit(p: ChainPosition, mark: bigint, index: bigint) {
  const size = p.margin * BigInt(p.leverage),
    funding = paid(p, index);
  const raw =
    floor(size * (mark - p.entry) * (p.long ? 1n : -1n), p.entry) - funding;
  const pnl = big(-p.margin, small(size, floor(raw, UNIT) * UNIT));
  return { pnl: Number(pnl / UNIT), funding: Number(funding) / Number(UNIT) };
}
/** Whether this market's mark may fill something asked for at `since`. */
export const ready = (m: ChainMarket, since: bigint, now: number) =>
  m.at > since && !m.moving && now - Number(m.at) < MAX_AGE - 60;
/** Whether a position's trader asked to close it, or the mark reached one of its exits. */
export const exiting = (p: ChainPosition, mark: bigint) => {
  const up = p.long ? p.take : p.stop,
    down = p.long ? p.stop : p.take;
  return p.closing || (up > 0n && mark >= up) || (down > 0n && mark <= down);
};
