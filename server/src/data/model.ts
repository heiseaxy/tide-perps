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
  mode: "demo" | "snapshot" | "scenario" | "live";
  asOf: number;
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
  mode: Market["mode"];
};
export type Fill = Position & {
  exit: number;
  closed: number;
  pnl: number;
  reason: "Closed" | "Liquidated";
  /** Testnet transaction hash */
  tx?: string;
};
export type Wallet = {
  available: number;
  markets: Market[];
  positions: Position[];
  history: Fill[];
  revision: number;
};
export type Desk = Omit<Wallet, "positions"> & {
  positions: (Position & { pnl: number })[];
};
