import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { plan, liquidatable, feedOk } =
  await import("../server/src/chain/keeper.ts");
const time = 1e9;
const at = (age, ...marks) => marks.map((mark) => ({ mark, at: time - age }));
const A = 1000000,
  B = 2000000;
test("posts changes, waits out the contract's gap, keeps a heartbeat", () => {
  assert.equal(plan(at(100, A, B), [1010000, B], null, time), null);
  assert.deepEqual(plan(at(300, A, B), [1010000, B], null, time), [1010000, B]);
  assert.equal(plan(at(300, A, B), [A, B], null, time), null);
  assert.deepEqual(plan(at(800, A, B), [A, B], null, time), [A, B]);
});
test("a big jump needs two readings, goes out in steps, and holds up no other market", () => {
  const crash = [500000, B];
  assert.deepEqual(plan(at(800, A, B), crash, null, time), [0, B]);
  assert.deepEqual(plan(at(800, A, B), crash, [A, B], time), [0, B]);
  assert.deepEqual(plan(at(800, A, B), crash, crash, time), [900100, B]);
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
test("liquidation rule matches the contract at the 90% edge", () => {
  const p = { long: true, leverage: 5, entry: 100000n };
  assert.equal(liquidatable(p, 82001n), false);
  assert.equal(liquidatable(p, 82000n), true);
  assert.equal(liquidatable({ ...p, long: false }, 118000n), true);
  assert.equal(liquidatable({ ...p, long: false }, 82000n), false);
});
test("the feed is healthy until 20 minutes pass without a post", () => {
  const now = 1e12,
    ago = (minutes) => now - minutes * 60_000;
  assert.equal(feedOk(ago(19), now), true);
  assert.equal(feedOk(ago(20), now), false);
  assert.equal(feedOk(null, now), false);
});
