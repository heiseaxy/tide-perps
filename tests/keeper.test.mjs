import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { plan, liquidatable } = await import("../server/src/chain/keeper.ts");
const now = [1000000, 2000000];
test("posts changes, waits out the contract's gap, keeps a heartbeat", () => {
  assert.deepEqual(plan([], now, null, 9e9), now);
  assert.equal(plan(now, [1010000, 2000000], null, 100), null);
  assert.deepEqual(
    plan(now, [1010000, 2000000], null, 300),
    [1010000, 2000000],
  );
  assert.equal(plan(now, now, null, 300), null);
  assert.deepEqual(plan(now, now, null, 800), now);
});
test("a big jump needs two readings and goes out in steps of under 10%", () => {
  const crash = [500000, 2000000];
  assert.equal(plan(now, crash, null, 800), null);
  assert.equal(plan(now, crash, now, 800), null);
  assert.deepEqual(plan(now, crash, crash, 800), [900100, 2000000]);
});
test("liquidation rule matches the contract at the 90% edge", () => {
  const p = { long: true, leverage: 5, entry: 100000n };
  assert.equal(liquidatable(p, 82001n), false);
  assert.equal(liquidatable(p, 82000n), true);
  assert.equal(liquidatable({ ...p, long: false }, 118000n), true);
  assert.equal(liquidatable({ ...p, long: false }, 82000n), false);
});
