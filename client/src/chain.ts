import { Networks, contract, rpc } from "@stellar/stellar-sdk";
import deployment from "../../deployment.json";
import specs from "../../contracts/spec.json";
import {
  UNIT,
  MAX_AGE,
  hourly,
  indexAt,
  maxGap,
  profit,
  type Candle,
  type ChainMarket,
  type ChainOrder,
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
    5: "You can hold 10 positions and orders at once. Close one first.",
    6: "That position is already closed.",
    7: "The TVL feed is out of date, so trading is paused until the next update. You can still withdraw.",
    8: "TVL moved more than 1% before the order filled.",
    9: "The pool cannot cover a position this large right now. Try a smaller one.",
    15: "New positions in this market are halted. You can still close yours.",
    16: "That is not a DefiLlama protocol name.",
    17: "That protocol is already listed.",
    18: "The market list is full.",
    19: "This market is at its open interest limit. Try a smaller size or the other side.",
    21: "This position is already closing.",
    22: "The take profit and stop loss are on the wrong sides of each other.",
    23: "The TVL that fills this has already arrived.",
    11: "New deposits and trades are paused. You can still close and withdraw.",
  },
  token: {
    2: "Not enough test dollars in your wallet.",
    5: "You already collected test dollars today. Try again tomorrow.",
  },
};
/** Why an order did not open. */
export const refusal = (code: number) => messages.tide[code] ?? "";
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

export type Live = {
  desk: Desk;
  address: string;
  wallet: number;
  /** null until the account is activated */
  xlm: number | null;
  marksAt: number;
  /** Listed, but without a first TVL yet. */
  waiting: string[];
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
type Charts = {
  protocols: Record<string, { name: string; bars: Candle[] }>;
  marks: { time: number; marks: number[] }[];
};
let charts: { at: number; data: Charts } | undefined;
async function loadCharts() {
  if (charts && Date.now() - charts.at < 60000) return charts.data;
  const data = await getJson<Charts>("/charts");
  if (Object.keys(data.protocols).length) charts = { at: Date.now(), data };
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
      ? getJson<{
          fills: (Omit<Fill, "market"> & { market: number })[];
          current: boolean;
        }>("/history/" + address).catch(() => null)
      : { fills: [], current: true },
  ]);
  const listed: ChainMarket[] = state.markets;
  if (!listed.some((m) => m.mark))
    throw new Plain("The TVL feed has not started yet. Try again in a minute.");
  const start = Math.floor(Date.now() / DAY) * DAY,
    posted = (chart?.marks ?? []).filter((m) => m.time >= start);
  const pool: bigint = state.pool;
  const markets: Market[] = listed.map((m, index) => {
    const { slug: id, halted, moving } = m;
    const mark = Number(m.mark),
      at = Number(m.at) * 1000,
      today = posted.map((p) => p.marks[index]).filter(Boolean),
      known = chart?.protocols[id],
      bars = [...(known?.bars ?? [])],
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
    return {
      id,
      index,
      name: known?.name ?? id[0].toUpperCase() + id.slice(1).replace(/-/g, " "),
      mark,
      at,
      stale: Date.now() - at > MAX_AGE * 1000,
      halted,
      moving,
      long: Number(m.long / UNIT),
      short: Number(m.short / UNIT),
      gap: Number(maxGap(pool, m) / UNIT),
      funding: hourly(pool, m),
      bars,
    };
  });
  const common = (p: ChainOrder | ChainPosition) => ({
    id: String(p.id),
    market: listed[p.market].slug,
    side: p.long ? ("long" as const) : ("short" as const),
    margin: Number(p.margin / UNIT),
    leverage: p.leverage,
  });
  const positions = ((account?.positions ?? []) as ChainPosition[]).map((p) => {
    const m = listed[p.market];
    return {
      ...common(p),
      entry: Number(p.entry),
      opened: Number(p.opened) * 1000,
      take: Number(p.take),
      stop: Number(p.stop),
      closing: p.closing,
      ...profit(p, m.mark, indexAt(pool, m, Date.now() / 1000)),
    };
  });
  return {
    address,
    wallet: Number(BigInt(wallet) / UNIT),
    xlm,
    marksAt: Math.max(...markets.map((m) => m.at)),
    waiting: markets.filter((m) => !m.mark).map((m) => m.id),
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
      markets: markets.filter((m) => m.mark),
      orders: ((account?.orders ?? []) as ChainOrder[]).map(common),
      positions,
      history: (past?.fills ?? []).map((f) => ({
        ...f,
        market: listed[f.market].slug,
      })),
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
/** Accepts a DefiLlama link or slug, and checks that Tide's feed can use it. */
async function addMarket(a: string, text: string) {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/^.*\/protocol\/(tvl\/)?/, "")
    .replace(/[/?#].*$/, "");
  if (!/^[a-z0-9.-]{1,48}$/.test(slug)) throw new Plain(messages.tide[16]);
  const tvl = await fetch("https://api.llama.fi/tvl/" + slug, {
    signal: AbortSignal.timeout(15000),
  }).then(
    (r) => (r.ok ? r.json() : null),
    () => {
      throw new Plain("DefiLlama did not answer. Try again in a minute.");
    },
  );
  if (typeof tvl !== "number")
    throw new Plain(`DefiLlama has no protocol called “${slug}”.`);
  if (tvl < 1e6) throw new Plain("Tide lists protocols with a TVL above $1M.");
  await send("tide", a, "add_market", { slug });
  return slug;
}
export const admin = {
  addMarket,
  halt: (a: string, market: number, halted: boolean) =>
    send("tide", a, "set_halted", { market, halted }),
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
export type Exits = { take: number; stop: number };
/** Opens at the next TVL, if it is within 1% of the one shown. */
export const open = (
  user: string,
  m: Market,
  side: Side,
  margin: number,
  leverage: number,
  { take, stop }: Exits,
) =>
  send("tide", user, "open", {
    user,
    market: m.index,
    long: side === "long",
    margin: money(margin),
    leverage,
    limit: BigInt(
      side === "long" ? Math.ceil(m.mark * 1.01) : Math.floor(m.mark * 0.99),
    ),
    take: BigInt(take),
    stop: BigInt(stop),
  });
export const close = (user: string, id: string) =>
  send("tide", user, "close", { user, id: Number(id) });
/** Takes back an order, or a request to close. */
export const cancel = (user: string, id: string) =>
  send("tide", user, "cancel", { user, id: Number(id) });
export const setExits = (user: string, id: string, { take, stop }: Exits) =>
  send("tide", user, "set_exits", {
    user,
    id: Number(id),
    take: BigInt(take),
    stop: BigInt(stop),
  });
