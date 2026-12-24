import { Keypair } from "@stellar/stellar-sdk";
import type { ChainMarket, ChainPosition } from "../data/model.js";
import { tide } from "./contract.js";
import { sync, holders } from "./index.js";
import { refreshHistory } from "./history.js";
// Two jobs: post DefiLlama's TVL to the contract, and liquidate positions that lost 90%.
const SOURCE = process.env.TVL_SOURCE || "https://api.llama.fi/tvl/"; // overridden only by tests
const POLL = Number(process.env.TVL_POLL_MS || 5 * 60_000), // how often DefiLlama is read
  HEARTBEAT = 12 * 60, // post at least this often (seconds), changed or not
  GAP = 245, // the contract refuses updates closer than 240 s
  STEP = 0.0999; // and moves above 10% per update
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
 * What to post, or null to wait. A market's first value, or a jump above 10%, must show up in
 * two readings in a row. A jump then goes out in steps the contract accepts. 0 skips a market.
 */
export function plan(
  now: { mark: number; at: number }[],
  next: number[],
  before: number[] | null,
  time: number,
) {
  if (!now.length || time - Math.max(...now.map((m) => m.at)) < GAP)
    return null;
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
    (v, i) => v && (v !== now[i].mark || time - now[i].at >= HEARTBEAT),
  );
  return due ? post : null;
}
/** The contract's rule: a loss of at least 90% of the margin. */
export function liquidatable(p: ChainPosition, mark: bigint) {
  const move = (mark - p.entry) * (p.long ? 1n : -1n);
  return -move * BigInt(p.leverage) * 100n >= p.entry * 90n;
}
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
  let next: number[] | null = null,
    before: number[] | null = null,
    polled = 0;
  const note = (markets: ChainMarket[]) =>
    (posted = Math.max(0, ...markets.map((m) => Number(m.at))) * 1000);
  async function tick() {
    // One failed step must not stop the ones after it.
    let { markets } = (await chain.state()).result;
    note(markets);
    const added = next?.length !== markets.length;
    let fresh = true;
    if (added || Date.now() - polled >= POLL) {
      const values = await readTvl(markets);
      fresh = values.some((v) => v);
      if (fresh) {
        before = next;
        next = values;
        polled = Date.now();
      }
    }
    const post =
      fresh &&
      next &&
      plan(
        markets.map((m) => ({ mark: Number(m.mark), at: Number(m.at) })),
        next,
        before,
        Date.now() / 1000,
      );
    if (post) {
      await (await chain.set_marks({ marks: post.map(BigInt) })).signAndSend();
      console.log(
        new Date().toISOString(),
        "Posted TVL",
        post.map((n) => (n / 1e7).toFixed(3) + "B").join(" "),
      );
      ({ markets } = (await chain.state()).result);
      note(markets);
    }
    await sync().catch((e) => warn("Event sync", e));
    for (const user of holders())
      try {
        const { positions } = (await chain.account({ user })).result;
        for (const p of positions) {
          const { mark, at } = markets[p.market];
          if (Date.now() / 1000 - Number(at) > 29 * 60) continue;
          if (liquidatable(p, mark)) {
            const tx = { keeper: key.publicKey(), user, id: p.id };
            await (await chain.liquidate(tx)).signAndSend();
            console.log("Liquidated position", p.id);
          }
        }
      } catch (e) {
        warn("Liquidation check", e);
      }
  }
  const loop = async () => {
    await tick().catch((e) => warn("Keeper", e));
    setTimeout(loop, 30_000).unref();
  };
  void loop();
}
