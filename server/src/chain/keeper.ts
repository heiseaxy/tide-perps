import { Keypair } from "@stellar/stellar-sdk";
import { symbols } from "../data/model.js";
import { tide, type ChainPosition, type ChainState } from "./contract.js";
import { sync, holders } from "./index.js";
import { refreshHistory } from "./history.js";
// Two jobs: post DefiLlama's TVL to the contract, and liquidate positions that lost 90%.
const SOURCE = process.env.TVL_SOURCE || "https://api.llama.fi/tvl/"; // overridden only by tests
const POLL = Number(process.env.TVL_POLL_MS || 5 * 60_000), // how often DefiLlama is read
  HEARTBEAT = 12 * 60, // post at least this often (seconds), changed or not
  GAP = 245, // the contract refuses updates closer than 240 s
  STEP = 0.0999; // and moves above 10% per update
export const status = { on: false, lastPost: 0, lastTick: 0, error: "" };

async function read(id: string) {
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
      problem = e instanceof Error ? e.message : String(e);
    }
  }
  throw Error(`DefiLlama ${id}: ${problem}`);
}
/** All five or nothing: an old value must never be posted as a new one. */
export const readTvl = (): Promise<number[]> => Promise.all(symbols.map(read));
/**
 * What to post, or null to wait. A jump above 10% must show up in two readings in a row,
 * then goes out in steps the contract accepts.
 */
export function plan(
  now: number[],
  next: number[],
  before: number[] | null,
  age: number,
) {
  if (age < GAP) return null;
  if (!now.length) return next;
  const jump = next.some((v, i) => Math.abs(v / now[i] - 1) > STEP);
  const confirmed =
    before && next.every((v, i) => Math.abs(v / before[i] - 1) < 0.02);
  if (jump && !confirmed) return null;
  if (age < HEARTBEAT && next.every((v, i) => v === now[i])) return null;
  return next.map((v, i) =>
    Math.min(
      Math.floor(now[i] * (1 + STEP)),
      Math.max(Math.ceil(now[i] * (1 - STEP)), v),
    ),
  );
}
/** The contract's rule: a loss of at least 90% of the margin. */
export function liquidatable(p: ChainPosition, mark: bigint) {
  const move = (mark - p.entry) * (p.long ? 1n : -1n);
  return -move * BigInt(p.leverage) * 100n >= p.entry * 90n;
}
export function startKeeper() {
  const secret = process.env.FEEDER_SECRET;
  void refreshHistory();
  setInterval(() => void refreshHistory(), 2 * 60_000).unref();
  if (!secret) {
    console.log(
      "No FEEDER_SECRET: reading the chain only, no feed or liquidations",
    );
    return;
  }
  const key = Keypair.fromSecret(secret),
    chain = tide(key);
  let next: number[] | null = null,
    before: number[] | null = null,
    polled = 0;
  async function tick() {
    // A failed read must not stop the liquidation checks below; it is retried next round.
    let missed: unknown;
    if (Date.now() - polled >= POLL)
      try {
        const fresh = await readTvl();
        before = next;
        next = fresh;
        polled = Date.now();
      } catch (e) {
        missed = e;
      }
    let state: ChainState = (await chain.state()).result;
    const now = state.marks.map(Number);
    const post =
      !missed &&
      next &&
      plan(now, next, before, Date.now() / 1000 - Number(state.marks_at));
    if (post) {
      await (await chain.set_marks({ marks: post.map(BigInt) })).signAndSend();
      status.lastPost = Date.now();
      console.log(
        new Date().toISOString(),
        "Posted TVL",
        post.map((n) => (n / 1e7).toFixed(3) + "B").join(" "),
      );
      state = (await chain.state()).result;
    }
    await sync();
    if (Date.now() / 1000 - Number(state.marks_at) > 29 * 60) {
      if (missed) throw missed;
      return;
    }
    for (const user of holders()) {
      const { positions } = (await chain.account({ user })).result;
      for (const p of positions)
        if (liquidatable(p, state.marks[p.market])) {
          await (
            await chain.liquidate({ keeper: key.publicKey(), user, id: p.id })
          ).signAndSend();
          console.log("Liquidated position", p.id);
        }
    }
    if (missed) throw missed;
  }
  status.on = true;
  const loop = async () => {
    try {
      await tick();
      status.error = "";
    } catch (e) {
      status.error = e instanceof Error ? e.message.split("\n")[0] : String(e);
      console.warn(new Date().toISOString(), "Keeper:", status.error);
    }
    status.lastTick = Date.now();
    setTimeout(loop, 30_000).unref();
  };
  void loop();
}
