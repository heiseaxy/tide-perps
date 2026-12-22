export const symbols = ["lido", "aave", "morpho", "uniswap", "ethena"] as const;
export type SymbolId = (typeof symbols)[number];
export type Side = "long" | "short";
export type Candle = {
  time: number;
  o: number;
  h: number;
  l: number;
  c: number;
};
export type Market = {
  id: SymbolId;
  name: string;
  mark: number;
  bars: Candle[];
};
export type Position = {
  id: string;
  market: SymbolId;
  side: Side;
  margin: number;
  leverage: number;
  entry: number;
  opened: number;
};
export type Fill = Position & {
  exit: number;
  closed: number;
  pnl: number;
  reason: "Closed" | "Liquidated";
  /** Testnet transaction hash */
  tx?: string;
};
export type Desk = {
  available: number;
  markets: Market[];
  positions: (Position & { pnl: number })[];
  history: Fill[];
};
