import { scValToNative } from "@stellar/stellar-sdk";
import { db } from "../data/store.js";
import { deployment, server } from "./contract.js";
// A copy of the contract's events, so trade history outlives the network's one-week window.
const id = deployment.tide;
db.exec(`
CREATE TABLE IF NOT EXISTS chain_cursor(contract TEXT PRIMARY KEY, cursor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chain_open(contract TEXT, user TEXT, id INTEGER, PRIMARY KEY(contract,id));
CREATE TABLE IF NOT EXISTS chain_fill(contract TEXT, id INTEGER, user TEXT, closed INTEGER, data TEXT, PRIMARY KEY(contract,id));
CREATE TABLE IF NOT EXISTS chain_mark(contract TEXT, time INTEGER, marks TEXT, PRIMARY KEY(contract,time));`);
const cents = (n: bigint) => Number(n / 100000n);
type Closed = {
  id: number;
  market: number;
  long: boolean;
  margin: bigint;
  leverage: number;
  entry: bigint;
  exit: bigint;
  pnl: bigint;
  fees: bigint;
  opened: bigint;
  reason: number;
};
type Cancelled = Closed & { mark: bigint; placed: bigint };
const reasons = ["Closed", "Take profit", "Stop loss", "Liquidated"];
/** An order is followed from the moment it is placed; its position keeps its number. */
function save(
  name: string,
  user: string,
  data: unknown,
  time: number,
  tx: string,
) {
  if (name === "ordered")
    db.prepare("INSERT OR IGNORE INTO chain_open VALUES(?,?,?)").run(
      id,
      user,
      (data as Closed).id,
    );
  else if (name === "closed" || name === "cancelled") {
    const c = data as Cancelled,
      open = name === "closed";
    db.prepare("DELETE FROM chain_open WHERE contract=? AND id=?").run(
      id,
      c.id,
    );
    if (!open && !c.reason) return; // the trader took it back
    const fill = {
      id: String(c.id),
      market: c.market,
      side: c.long ? "long" : "short",
      margin: cents(c.margin),
      leverage: c.leverage,
      entry: open ? Number(c.entry) : 0,
      exit: Number(open ? c.exit : c.mark),
      pnl: open ? cents(c.pnl - c.fees) : 0,
      opened: Number(open ? c.opened : c.placed) * 1000,
      closed: time,
      reason: open ? reasons[c.reason] : "Not opened",
      code: open ? undefined : c.reason,
      tx,
    };
    db.prepare("INSERT OR IGNORE INTO chain_fill VALUES(?,?,?,?,?)").run(
      id,
      c.id,
      user,
      time,
      JSON.stringify(fill),
    );
  } else if (name === "marks_set")
    db.prepare("INSERT OR IGNORE INTO chain_mark VALUES(?,?,?)").run(
      id,
      time,
      JSON.stringify((data as { marks: bigint[] }).marks.map(Number)),
    );
}
async function pull() {
  const filters = [{ type: "contract" as const, contractIds: [id] }];
  const row = db
    .prepare("SELECT cursor FROM chain_cursor WHERE contract=?")
    .get(id);
  let cursor = row ? String(row.cursor) : "";
  for (let page = 0; page < 40; page++) {
    let result;
    try {
      result = await server.getEvents(
        cursor
          ? { filters, cursor, limit: 200 }
          : { filters, startLedger: deployment.startLedger, limit: 200 },
      );
    } catch (e) {
      // The start or cursor is older than the network keeps: continue from the oldest it has.
      const { oldestLedger } = await server.getHealth();
      const at = cursor
        ? Number(BigInt(cursor.split("-")[0]) >> 32n)
        : deployment.startLedger;
      if (at > oldestLedger) throw e;
      console.warn("Event history has a gap before ledger", oldestLedger);
      result = await server.getEvents({
        filters,
        startLedger: oldestLedger + 10,
        limit: 200,
      });
    }
    db.exec("BEGIN");
    try {
      for (const e of result.events) {
        const [name, user] = e.topic.map((t) => scValToNative(t));
        save(
          name,
          user,
          scValToNative(e.value),
          Date.parse(e.ledgerClosedAt),
          e.txHash,
        );
      }
      db.prepare("INSERT OR REPLACE INTO chain_cursor VALUES(?,?)").run(
        id,
        result.cursor,
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    const seen = Number(BigInt(result.cursor.split("-")[0]) >> 32n);
    if (
      result.cursor === cursor ||
      (!result.events.length && seen >= result.latestLedger - 1)
    )
      return;
    cursor = result.cursor;
  }
}
let running: Promise<void> | undefined,
  last = 0;
/** Catch up with the chain; callers within 2 s share one run. */
export function sync() {
  if (running) return running;
  if (Date.now() - last < 2000) return Promise.resolve();
  // One more try after a dropped connection; progress is saved page by page.
  const again = () => new Promise((r) => setTimeout(r, 1000)).then(pull);
  running = pull()
    .catch(again)
    .finally(() => {
      last = Date.now();
      running = undefined;
    });
  return running;
}
export const fills = (user: string) =>
  db
    .prepare(
      "SELECT data FROM chain_fill WHERE contract=? AND user=? ORDER BY closed DESC, id DESC LIMIT 200",
    )
    .all(id, user)
    .map((r) => JSON.parse(String(r.data)));
export const holders = () =>
  db
    .prepare("SELECT DISTINCT user FROM chain_open WHERE contract=?")
    .all(id)
    .map((r) => String(r.user));
export const marks = (since: number) =>
  db
    .prepare(
      "SELECT time, marks FROM chain_mark WHERE contract=? AND time>=? ORDER BY time",
    )
    .all(id, since)
    .map((r) => ({
      time: Number(r.time),
      marks: JSON.parse(String(r.marks)) as number[],
    }));
