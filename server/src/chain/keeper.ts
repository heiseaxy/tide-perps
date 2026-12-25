import { Keypair } from "@stellar/stellar-sdk";
import {
  exiting,
  indexAt,
  profit,
  ready,
  type ChainMarket,
  type ChainPosition,
} from "../data/model.js";
import { tide, type ChainAccount } from "./contract.js";
import { sync, holders } from "./index.js";
import { refreshHistory } from "./history.js";
// Three jobs: post DefiLlama's TVL to the contract, fill the orders and exits it settles, and
// liquidate positions that lost 90%.
const SOURCE = process.env.TVL_SOURCE || "https://api.llama.fi/tvl/"; // overridden only by tests
const POLL = Number(process.env.TVL_POLL_MS || 5 * 60_000), // how often DefiLlama is read
  HEARTBEAT = 10 * 60, // post on the first read after this (seconds), so within 12 minutes
  GAP = 65, // the contract refuses readings closer than 60 s
  STEP = 0.0499; // and moves above 5% per update
const why = (e: unknown) =>
  e instanceof Error ? e.message.split("\n")[0] : String(e);
const warn = (what: string, e: unknown) =>
  console.warn(new Date().toISOString(), what + ":", why(e));

const SLUG = /^[a-z0-9.-]{1,48}$/;
async function read(id: string) {
  if (!SLUG.test(id)) throw Error(`Invalid slug: ${id}`);
  let problem = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 1500 * attempt));
    try {
      const r = await fetch(SOURCE + id, {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
      const usd: unknown = r.ok ? await r.json() : null;
      if (
        typeof usd === "number" &&
        Number.isFinite(usd) &&
        usd >= 1e6 &&
        usd <= 1e12
      )
        return Math.round(usd / 100);
      problem = r.ok ? "unusable value" : `HTTP ${r.status}`;
    } catch (e) {
      problem = why(e);
    }
  }
  throw Error(`DefiLlama ${id}: ${problem}`);
}
/** One value per market; 0 where DefiLlama gave none, so an old value never passes as new. */
const readTvl = (markets: ChainMarket[]) =>
  Promise.all(
    markets.map((m) =>
      read(m.slug).catch((e) => {
        warn("Feed", e);
        return 0;
      }),
    ),
  );
/**
 * What to post, or null to wait. A market's first value, or a jump above 5%, must match a
 * reading from some minutes earlier (`before`). A jump then goes out in steps the contract
 * accepts. 0 skips a market. `waiting` marks the markets where someone needs a new TVL.
 */
export function plan(
  now: { mark: number; at: number }[],
  next: number[],
  before: number[] | null,
  time: number,
  waiting: boolean[] = [],
) {
  if (!rested(now, time)) return null;
  const post = now.map(({ mark }, i) => {
    const v = next[i],
      seen = before?.[i],
      confirmed = !!seen && Math.abs(v / seen - 1) < 0.02;
    if (!v || ((!mark || Math.abs(v / mark - 1) > STEP) && !confirmed))
      return 0;
    if (!mark) return v;
    return Math.min(
      Math.floor(mark * (1 + STEP)),
      Math.max(Math.ceil(mark * (1 - STEP)), v),
    );
  });
  const due = post.some(
    (v, i) =>
      v && (waiting[i] || v !== now[i].mark || time - now[i].at >= HEARTBEAT),
  );
  return due ? post : null;
}
/** Whether the contract would take a new reading. */
const rested = (now: { at: number }[], time: number) =>
  now.length > 0 && time - Math.max(...now.map((m) => m.at)) >= GAP;
/** The contract's rule: a loss of at least 90% of the margin. */
export const liquidatable = (p: ChainPosition, mark: bigint, index: bigint) =>
  BigInt(-profit(p, mark, index).pnl) * 100000n * 100n >= p.margin * 90n;
const STALE = 20 * 60_000; // the contract stops trades at 30 minutes; this leaves time to act
let posted: number | null = null; // newest TVL post on the contract; null without a key
/** Whether TVL is still reaching the contract. */
export const feedOk = (last: number | null, now: number) =>
  last !== null && now - last < STALE;
export const feed = () => ({
  ok: feedOk(posted, Date.now()),
  lastPost: posted && new Date(posted).toISOString(),
});
export function startKeeper() {
  void refreshHistory();
  setInterval(refreshHistory, 2 * 60_000).unref();
  const secret = process.env.FEEDER_SECRET;
  if (!secret) return console.log("No FEEDER_SECRET: no feed, no liquidations");
  posted = Date.now(); // until the first read, count from the start
  const key = Keypair.fromSecret(secret),
    chain = tide(key);
  let readings: { at: number; values: number[] }[] = [];
  const seconds = () => Date.now() / 1000;
  const note = (markets: ChainMarket[]) =>
    (posted = Math.max(0, ...markets.map((m) => Number(m.at))) * 1000);
  async function tick() {
    // One failed step must not stop the ones after it.
    let { markets, pool } = (await chain.state()).result;
    note(markets);
    await sync().catch((e) => warn("Event sync", e));
    const accounts: ({ user: string } & ChainAccount)[] = [];
    for (const user of holders())
      await chain.account({ user }).then(
        (t) => accounts.push({ user, ...t.result }),
        (e) => warn("Account", e),
      );
    const waiting = markets.map(
      (m, i) =>
        m.moving ||
        accounts.some(
          (a) =>
            a.orders.some((o) => o.market === i && o.placed >= m.at) ||
            a.positions.some(
              (p) => p.market === i && p.closing && p.since >= m.at,
            ),
        ),
    );
    const now = markets.map((m) => ({
        mark: Number(m.mark),
        at: Number(m.at),
      })),
      last = readings.at(-1);
    if (
      rested(now, seconds()) &&
      (waiting.includes(true) ||
        last?.values.length !== markets.length ||
        Date.now() - last.at >= POLL)
    ) {
      // An order placed while DefiLlama is being read must wait for the next reading.
      const at = Date.now(),
        next = await readTvl(markets),
        before = readings.findLast((r) => at - r.at >= POLL * 0.8);
      if (next.some((v) => v))
        readings = [
          ...readings.filter((r) => at - r.at < POLL * 3),
          { at, values: next },
        ];
      const post = plan(now, next, before?.values ?? null, at / 1000, waiting);
      if (post) {
        const marks = post.map(BigInt),
          read = BigInt(Math.floor(at / 1000));
        await (await chain.set_marks({ marks, read })).signAndSend();
        console.log(
          new Date().toISOString(),
          "Posted TVL",
          post.map((n) => (n / 1e7).toFixed(3) + "B").join(" "),
        );
        ({ markets, pool } = (await chain.state()).result);
        note(markets);
      }
    }
    const fill = async (user: string, id: number) => {
      const { result } = await (await chain.fill({ user, id })).signAndSend();
      console.log("Filled", id, result ? `refused (${result})` : "");
    };
    for (const { user, orders, positions } of accounts) {
      for (const o of orders)
        if (ready(markets[o.market], o.placed, seconds()))
          await fill(user, o.id).catch((e) => warn("Order " + o.id, e));
      for (const p of positions)
        try {
          const m = markets[p.market];
          if (seconds() - Number(m.at) > 29 * 60) continue;
          if (exiting(p, m.mark) && ready(m, p.since, seconds()))
            await fill(user, p.id);
          else if (liquidatable(p, m.mark, indexAt(pool, m, seconds()))) {
            const tx = { keeper: key.publicKey(), user, id: p.id };
            await (await chain.liquidate(tx)).signAndSend();
            console.log("Liquidated position", p.id);
          }
        } catch (e) {
          warn("Position " + p.id, e);
        }
    }
  }
  const loop = async () => {
    await tick().catch((e) => warn("Keeper", e));
    setTimeout(loop, 20_000).unref();
  };
  void loop();
}
