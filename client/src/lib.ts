import type { Market, Desk } from "../../server/src/data/model";
export type {
  Market,
  Desk,
  Candle,
  Side,
  SymbolId,
  Position,
} from "../../server/src/data/model";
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
  const bars = m.mode === "demo" ? m.bars.slice(-24) : m.bars;
  return {
    delta: (m.mark / bars[0].o - 1) * 100,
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
const storage = "tide.demo.wallet";
let starting: Promise<string> | undefined;
async function request<T>(
  path: string,
  token?: string,
  body?: object,
): Promise<T> {
  const response = await fetch(apiBase + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (response.status === 401) localStorage.removeItem(storage);
  const json = await response.json();
  if (!response.ok)
    throw Error(json.error?.message || "Unable to reach the desk.");
  return json;
}
export async function load() {
  let token = localStorage.getItem(storage);
  if (!token) {
    starting ??= request<{ token: string }>("/session", undefined, {})
      .then((s) => {
        localStorage.setItem(storage, s.token);
        return s.token;
      })
      .finally(() => {
        starting = undefined;
      });
    token = await starting;
  }
  return request<Desk>("/state", token);
}
export function send(path: string, data: object) {
  return request<Desk>(path, localStorage.getItem(storage) || "", data);
}
export function reset() {
  localStorage.removeItem(storage);
  location.reload();
}
export type Act = (
  path: string,
  data: object,
  message: string,
  done?: () => void,
) => void;
