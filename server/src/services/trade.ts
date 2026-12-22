import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  symbols,
  type Wallet,
  type Position,
  type Desk,
  type Market,
  type SymbolId,
} from "../data/model.js";
import { Problem } from "../data/store.js";
const code = new WebAssembly.Module(
  readFileSync(new URL("../../../contracts/tide.wasm", import.meta.url)),
);
// quote is pure. Never allow local calls to wallet-authorized host functions.
function deny(): never {
  throw Error("Testnet host required");
}
const wasm = new WebAssembly.Instance(code, {
  a: { 0: deny },
  l: { _: deny, 0: deny, 1: deny, 2: deny },
});
const quote = wasm.exports.quote as (...v: bigint[]) => bigint;
const val = (n: number) => (BigInt(n) << 32n) | 4n;
export const market = (w: Wallet, id: SymbolId) =>
  w.markets.find((m) => m.id === id)!;
function pnl(p: Position, mark: number) {
  const flags =
    symbols.indexOf(p.market) * 16 + (p.side === "short" ? 8 : 0) + p.leverage;
  return Number(
    quote(val(p.entry), val(p.margin), val(flags), val(mark)) >> 32n,
  );
}
export function view(w: Wallet): Desk {
  return {
    ...w,
    positions: w.positions.map((p) => ({
      ...p,
      pnl: pnl(p, market(w, p.market).mark),
    })),
  };
}
export function open(
  w: Wallet,
  order: Pick<Position, "market" | "margin" | "side" | "leverage">,
) {
  const m = market(w, order.market);
  if (w.available < order.margin)
    throw new Problem(422, "Insufficient available demo balance.");
  if (w.positions.length >= 50)
    throw new Problem(422, "Close an existing position first.");
  w.available -= order.margin;
  w.positions.unshift({
    ...order,
    entry: m.mark,
    id: randomUUID(),
    opened: Date.now(),
    mode: m.mode,
  });
}
export function close(w: Wallet, id: string) {
  const index = w.positions.findIndex((p) => p.id === id);
  if (index < 0) throw new Problem(404, "Open position not found.");
  const [p] = w.positions.splice(index, 1),
    exit = market(w, p.market).mark,
    gain = pnl(p, exit);
  w.history.unshift({
    ...p,
    exit,
    pnl: gain,
    reason: gain === -p.margin ? "Liquidated" : "Closed",
    closed: Date.now(),
  });
  w.available += p.margin + gain;
}
export function reprice(w: Wallet, m: Market, next: number, asOf: number) {
  if (next < 1 || next > 536870911 || !Number.isSafeInteger(next))
    throw new Problem(422, "TVL outside the demo contract range.");
  const last = m.bars.at(-1)!;
  if (m.mode === "demo")
    Object.assign(last, {
      c: next,
      h: Math.max(last.h, next),
      l: Math.min(last.l, next),
    });
  else if (asOf > m.asOf)
    m.bars.push({
      time: asOf,
      o: m.mark,
      c: next,
      h: Math.max(next, m.mark),
      l: Math.min(next, m.mark),
    });
  if (m.bars.length > 720) m.bars.shift();
  m.mark = next;
  m.asOf = asOf;
  for (const p of [...w.positions])
    if (p.market === m.id && pnl(p, next) === -p.margin) close(w, p.id);
}
