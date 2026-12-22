import type { Market, Wallet, Candle, SymbolId } from "./model.js";
import { symbols } from "./model.js";
import { randomUUID } from "node:crypto";
// Fictional hourly candles. One mark tick = $100 TVL. Never splice into API history.
const fixtures = [
  ["Lido", 141000000, 3.84],
  ["Aave", 135000000, -1.26],
  ["Morpho", 86600000, 2.17],
  ["Uniswap", 25700000, -2.49],
  ["Ethena", 53000000, 1.63],
] as const;
export function simulated(id: SymbolId, now = Date.now()): Market {
  const index = symbols.indexOf(id),
    [name, mark, day] = fixtures[index];
  let seed = 195 + index * 311;
  function rand() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const bars: Candle[] = [];
  let c: number = mark;
  const path = [
    0.915, 0.927, 0.912, 0.94, 0.937, 0.96, 0.955, 0.942, 0.932, 0.95, 0.949,
    0.976, 0.994, 0.983, 0.967, 0.963, 0.972, 0.958, 0.973, 0.977, 0.996, 0.991,
    1.008, 1.004, 1,
  ];
  const end = Math.floor(now / 3600000) * 3600000;
  for (let i = 0; i < 720; i++) {
    const t = (i + 1) / 7;
    let o = Math.round(c * (1 + (rand() - 0.5) * 0.009));
    if (i < 168) {
      const a = Math.ceil(t),
        b = Math.floor(t);
      const target = path[24 - b] + (path[24 - a] - path[24 - b]) * (t - b);
      const factor =
        index === 0
          ? target
          : 1 + Math.sin(t * 0.74 + index) * 0.021 + Math.sin(t * 0.28) * 0.032;
      o = Math.round(
        o * 0.63 + mark * (factor + (rand() - 0.5) * 0.015) * 0.37,
      );
    }
    if (i === 23) o = Math.round(mark / (1 + day / 100));
    const h = Math.round(Math.max(c, o) + mark * rand() * 0.003),
      l = Math.round(Math.min(c, o) - mark * rand() * 0.003);
    bars.unshift({ time: end - i * 3600000, o, h, l, c });
    c = o;
  }
  return { id, name, mode: "demo", asOf: now, mark, bars };
}
export function makeWallet(): Wallet {
  const now = Date.now(),
    markets = symbols.map((id) => simulated(id, now));
  return {
    markets,
    revision: 0,
    available: 950000,
    positions: [
      {
        id: randomUUID(),
        market: "aave",
        side: "short",
        margin: 30000,
        leverage: 2,
        entry: 137800000,
        opened: now - 70000000,
        mode: "demo",
      },
      {
        id: randomUUID(),
        market: "morpho",
        side: "long",
        margin: 20000,
        leverage: 1,
        entry: 87800000,
        opened: now - 31000000,
        mode: "demo",
      },
    ],
    history: [],
  };
}
