import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { plan, liquidatable, feedOk } =
  await import("../server/src/chain/keeper.ts");
const { fee, indexAt, profit, ready, exiting } =
  await import("../server/src/data/model.ts");
const time = 1e9;
const at = (age, ...marks) => marks.map((mark) => ({ mark, at: time - age }));
const A = 1000000,
  B = 2000000;
test("posts changes, waits out the contract's gap, keeps a heartbeat", () => {
  assert.equal(plan(at(50, A, B), [1010000, B], null, time), null);
  assert.deepEqual(plan(at(300, A, B), [1010000, B], null, time), [1010000, B]);
  assert.equal(plan(at(300, A, B), [A, B], null, time), null);
  // Reads come 300-320 s apart: the second one after a post must post, or 12 minutes is missed.
  assert.deepEqual(plan(at(600, A, B), [A, B], null, time), [A, B]);
});
test("an unchanged TVL is posted at once when someone waits for it", () => {
  assert.equal(plan(at(50, A, B), [A, B], null, time, [true]), null);
  assert.deepEqual(plan(at(70, A, B), [A, B], null, time, [true]), [A, B]);
  assert.equal(plan(at(70, A, B), [0, B], null, time, [true]), null);
});
test("a big jump needs two readings, goes out in steps, and holds up no other market", () => {
  const crash = [500000, B];
  assert.deepEqual(plan(at(800, A, B), crash, null, time), [0, B]);
  assert.deepEqual(plan(at(800, A, B), crash, [A, B], time), [0, B]);
  assert.deepEqual(plan(at(800, A, B), crash, crash, time), [950100, B]);
});
test("a new market starts after two matching readings", () => {
  const now = [...at(300, A), { mark: 0, at: 0 }];
  assert.equal(plan(now, [A, B], [A], time), null);
  assert.equal(plan(now, [A, B], [A, B * 2], time), null);
  assert.deepEqual(plan(now, [A, B], [A, B], time), [A, B]);
});
test("a market without a reading is skipped and posted again as soon as it is back", () => {
  assert.equal(plan(at(800, A, B), [0, 0], null, time), null);
  assert.deepEqual(plan(at(800, A, B), [0, B], null, time), [0, B]);
  const now = [...at(300, A), ...at(1500, B)];
  assert.deepEqual(plan(now, [A, B], null, time), [A, B]);
});
const position = {
  long: true,
  leverage: 5,
  margin: 1000000000n, // $100
  entry: 100000n,
  index: 0n,
  take: 0n,
  stop: 0n,
  closing: false,
};
test("liquidation rule matches the contract at the 90% edge", () => {
  const p = position,
    short = { ...p, long: false };
  assert.equal(liquidatable(p, 82005n, 0n), false);
  assert.equal(liquidatable(p, 82000n, 0n), true);
  assert.equal(liquidatable(short, 118000n, 0n), true);
  assert.equal(liquidatable(short, 82000n, 0n), false);
  assert.equal(liquidatable(p, 82005n, 10n ** 15n), true); // funding tips it over
});
test("funding: the larger side pays, and only while the mark is usable", () => {
  const usd = (n) => BigInt(n) * 10n ** 7n;
  const m = { mark: 10n ** 8n, at: 0n, funded: 0n, index: 0n };
  Object.assign(m, { long: usd(8000), short: usd(3000) });
  const index = indexAt(usd(100000), m, 1800);
  assert.equal(index, 5n * 10n ** 13n); // half the cap: 0.01% an hour, for half an hour
  assert.equal(indexAt(usd(100000), m, 9999), index);
  assert.deepEqual(profit(position, 100000n, index), { pnl: -3, funding: 2.5 });
  const short = { ...position, long: false };
  assert.deepEqual(profit(short, 100000n, index), { pnl: 2, funding: -2.5 });
  assert.equal(fee(2000), 1);
  assert.equal(fee(2100), 2);
});
test("orders and exits need a newer, settled TVL", () => {
  const m = { at: 100n, moving: false };
  assert.equal(ready(m, 99n, 100), true);
  assert.equal(ready(m, 100n, 100), false);
  assert.equal(ready({ ...m, moving: true }, 99n, 100), false);
  assert.equal(ready(m, 99n, 1900), false);
  const p = { ...position, take: 110000n, stop: 95000n },
    short = { ...p, long: false, take: 95000n, stop: 110000n };
  for (const [mark, out] of [
    [100000n, false],
    [110000n, true],
    [95000n, true],
  ])
    for (const x of [p, short]) assert.equal(exiting(x, mark), out);
  assert.equal(exiting({ ...position, closing: true }, 1n), true);
});
test("the feed is healthy until 20 minutes pass without a post", () => {
  const now = 1e12,
    ago = (minutes) => now - minutes * 60_000;
  assert.equal(feedOk(ago(19), now), true);
  assert.equal(feedOk(ago(20), now), false);
  assert.equal(feedOk(null, now), false);
});
