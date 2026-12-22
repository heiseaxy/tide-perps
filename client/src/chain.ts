import { Networks, contract, rpc } from "@stellar/stellar-sdk";
import deployment from "../../deployment.json";
import specs from "../../contracts/spec.json";
import {
  symbols,
  type Candle,
  type ChainPosition,
  type Desk,
  type Fill,
  type Market,
  type Position,
  type Side,
} from "./lib";
import { signer } from "./wallet";
// Money and positions come straight from the contract. Our server only supplies charts and history.
const rpcUrl = "https://soroban-testnet.stellar.org";
const server = new rpc.Server(rpcUrl, { timeout: 20000 });
export const explorer = "https://stellar.expert/explorer/testnet/";
export const contractUrl = explorer + "contract/" + deployment.tide;
const UNIT = 100000n; // token units (7 decimals) per cent
const MAX_AGE = 30 * 60; // seconds; the contract refuses trades on older marks
const DAY = 86400000;

type Tx = contract.AssembledTransaction<any>;
type Methods = Record<string, (args?: object) => Promise<Tx>>;
function connect(name: "tide" | "token", address?: string) {
  return new contract.Client(new contract.Spec(specs[name]), {
    contractId: deployment[name],
    networkPassphrase: Networks.TESTNET,
    rpcUrl,
    server,
    ...(address
      ? { publicKey: address, signTransaction: signer(address) }
      : {}),
  }) as unknown as Methods;
}
const readTide = connect("tide"),
  readToken = connect("token");

const messages: Record<string, Record<number, string>> = {
  tide: {
    1: "That amount is not allowed.",
    2: "Not enough balance. Deposit more first.",
    5: "You can hold 10 positions at once. Close one first.",
    6: "That position is already closed.",
    7: "The TVL feed is out of date, so trading is paused until the next update. You can still withdraw.",
    8: "TVL moved more than 1% from the price you saw. Check the new price and try again.",
    9: "The pool cannot cover a position this large right now. Try a smaller one.",
    11: "New deposits and trades are paused. You can still close and withdraw.",
  },
  token: {
    2: "Not enough test dollars in your wallet.",
    5: "You already collected test dollars today. Try again tomorrow.",
  },
};
/** An error whose message is already written for people. */
class Plain extends Error {}
export function readable(e: unknown, name = "tide") {
  if (e instanceof Plain) return e.message;
  const text =
    e instanceof Error
      ? e.message
      : typeof e === "object" && e && "message" in e
        ? String(e.message)
        : String(e);
  const code = /Error\(Contract, #(\d+)\)/.exec(text)?.[1];
  if (code)
    return (
      messages[name][Number(code)] ||
      `The contract refused this (code ${code}).`
    );
  if (/declin|reject|denied|cancel|user closed/i.test(text))
    return "Cancelled in your wallet. Nothing was sent.";
  if (
    /insufficient.*balance|txInsufficientBalance|TxInsufficientBalance/i.test(
      text,
    )
  )
    return "Not enough test XLM for the network fee. Get more from the wallet menu.";
  if (/not found/i.test(text) && /account/i.test(text))
    return "This account has no test XLM yet. Open the wallet menu to activate it.";
  return text.split("\n")[0].slice(0, 220) || "The request failed.";
}
async function send(
  name: "tide" | "token",
  address: string,
  method: string,
  args: object,
) {
  try {
    const tx = await connect(name, address)[method](args);
    if (tx.simulation && rpc.Api.isSimulationError(tx.simulation))
      throw Error(tx.simulation.error);
    const sent = await tx.signAndSend();
    if (sent.getTransactionResponse?.status !== "SUCCESS")
      throw Error(
        "The network did not confirm this. Refresh before trying again.",
      );
    return sent.result;
  } catch (e) {
    throw new Plain(readable(e, name));
  }
}

/** Same rule as the contract: down to a cent, between −margin and +size. */
function profit(p: ChainPosition, mark: bigint) {
  const size = (p.margin / UNIT) * BigInt(p.leverage);
  const top = size * (mark - p.entry) * (p.long ? 1n : -1n);
  let pnl = top / p.entry;
  if (top < 0n && top % p.entry !== 0n) pnl--;
  const margin = p.margin / UNIT;
  return Number(pnl < -margin ? -margin : pnl > size ? size : pnl);
}
export type Live = {
  desk: Desk;
  address: string;
  wallet: number;
  /** null until the account is activated */
  xlm: number | null;
  marksAt: number;
  stale: boolean;
  paused: boolean;
  pool: number;
  /** Pool money that no open position needs. */
  free: number;
  admin: string;
  pendingAdmin: string;
  notice: string;
};
/** Sends one transaction, refreshes the desk and reports the outcome. */
export type Run = <T>(
  job: () => Promise<T>,
  message: string | ((result: T) => string),
  done?: () => void,
) => void;
export type Panel = { live: Live; busy: boolean; run: Run };
async function getJson<T>(path: string): Promise<T> {
  const r = await fetch("/api" + path, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error(`HTTP ${r.status}`);
  return r.json();
}
type Charts = { daily: Candle[][]; marks: { time: number; marks: number[] }[] };
let charts: { at: number; data: Charts } | undefined;
async function loadCharts() {
  if (charts && Date.now() - charts.at < 60000) return charts.data;
  const data = await getJson<Charts>("/charts");
  if (data.daily.every((d) => d.length)) charts = { at: Date.now(), data };
  return data;
}
async function xlmOf(address: string) {
  try {
    const entry = await server.getAccountEntry(address);
    return Number(BigInt(entry.balance.toString())) / 1e7;
  } catch (e) {
    if (/not found/i.test(String(e))) return null;
    throw e;
  }
}
export async function loadLive(address: string): Promise<Live> {
  const [state, account, wallet, xlm, chart, past] = await Promise.all([
    readTide.state().then((t) => t.result),
    address ? readTide.account({ user: address }).then((t) => t.result) : null,
    address
      ? readToken.balance({ id: address }).then((t) => t.result as bigint)
      : 0n,
    address ? xlmOf(address) : null,
    loadCharts().catch(() => null),
    address
      ? getJson<{ fills: Fill[]; current: boolean }>(
          "/history/" + address,
        ).catch(() => null)
      : { fills: [], current: true },
  ]);
  const at = Number(state.marks_at) * 1000,
    marks: bigint[] = state.marks;
  if (!marks.length)
    throw new Plain("The TVL feed has not started yet. Try again in a minute.");
  const start = Math.floor(Date.now() / DAY) * DAY,
    posted = (chart?.marks ?? []).filter((m) => m.time >= start);
  const markets: Market[] = symbols.map((id, i) => {
    const mark = Number(marks[i]),
      today = posted.map((m) => m.marks[i]),
      bars = [...(chart?.daily[i] ?? [])],
      last = bars.at(-1);
    // Today's candle: its opening value, then every value posted to the contract.
    const o =
      last && last.time >= start
        ? bars.pop()!.o
        : (today[0] ?? last?.c ?? mark);
    const all = [o, mark, ...today];
    bars.push({
      time: start,
      o,
      h: Math.max(...all),
      l: Math.min(...all),
      c: mark,
    });
    return { id, name: id[0].toUpperCase() + id.slice(1), mark, bars };
  });
  const positions = ((account?.positions ?? []) as ChainPosition[]).map(
    (p) => ({
      id: String(p.id),
      market: symbols[p.market],
      side: p.long ? ("long" as const) : ("short" as const),
      margin: Number(p.margin / UNIT),
      leverage: p.leverage,
      entry: Number(p.entry),
      opened: Number(p.opened) * 1000,
      pnl: profit(p, marks[p.market]),
    }),
  );
  const age = Date.now() / 1000 - Number(state.marks_at);
  return {
    address,
    wallet: Number(BigInt(wallet) / UNIT),
    xlm,
    marksAt: at,
    stale: age > MAX_AGE,
    paused: state.paused,
    pool: Number(BigInt(state.pool) / UNIT),
    admin: state.admin,
    pendingAdmin: state.pending_admin ?? "",
    free: Number(BigInt(state.pool - state.reserved) / UNIT),
    notice: past?.current
      ? ""
      : "Trade history may be missing recent trades. Balances and positions are current.",
    desk: {
      available: Number((account?.balance ?? 0n) / UNIT),
      markets,
      positions,
      history: past?.fills ?? [],
    },
  };
}
/** Free test XLM for a new account. */
export async function activate(address: string) {
  const r = await fetch(
    "https://friendbot.stellar.org/?addr=" + encodeURIComponent(address),
  );
  if (!r.ok && (await xlmOf(address)) === null)
    throw new Plain(
      "Stellar's test faucet did not answer. Try again in a minute.",
    );
}
const money = (cents: number) => BigInt(cents) * UNIT;
export const faucet = (to: string) => send("token", to, "faucet", { to });
export const deposit = (user: string, cents: number) =>
  send("tide", user, "deposit", { user, amount: money(cents) });
export const withdraw = (user: string, cents: number) =>
  send("tide", user, "withdraw", { user, amount: money(cents) });
export const admin = {
  accept: (a: string) => send("tide", a, "accept_admin", {}),
  propose: (a: string, new_admin: string) =>
    send("tide", a, "propose_admin", { new_admin }),
  pause: (a: string, paused: boolean) =>
    send("tide", a, "set_paused", { paused }),
  fund: (from: string, cents: number) =>
    send("tide", from, "fund", { from, amount: money(cents) }),
  defund: (a: string, cents: number) =>
    send("tide", a, "defund", { amount: money(cents) }),
};
/** The worst mark a trader accepts: 1% from the one shown. */
const limit = (mark: number, up: boolean) =>
  BigInt(up ? Math.ceil(mark * 1.01) : Math.floor(mark * 0.99));
export const open = (
  user: string,
  m: Market,
  side: Side,
  margin: number,
  leverage: number,
) =>
  send("tide", user, "open", {
    user,
    market: symbols.indexOf(m.id),
    long: side === "long",
    margin: money(margin),
    leverage,
    limit: limit(m.mark, side === "long"),
  });
/** Returns the realized P&L in cents. */
export const close = async (user: string, p: Position, mark: number) =>
  Number(
    (await send("tide", user, "close", {
      user,
      id: Number(p.id),
      limit: limit(mark, p.side === "short"),
    })) / UNIT,
  );
