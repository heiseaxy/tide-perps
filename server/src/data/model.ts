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
  pnl: number;
};
export type Fill = Position & {
  exit: number;
  closed: number;
  reason: "Closed" | "Liquidated";
  tx: string;
};
export type Desk = {
  available: number;
  markets: Market[];
  positions: Position[];
  history: Fill[];
};
/** A market and a position as the contract returns them. */
export type ChainMarket = {
  slug: string;
  mark: bigint;
  at: bigint;
  halted: boolean;
};
export type ChainPosition = {
  id: number;
  market: number;
  long: boolean;
  margin: bigint;
  leverage: number;
  entry: bigint;
  opened: bigint;
};
