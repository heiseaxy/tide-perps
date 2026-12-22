import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contract } from "@stellar/stellar-sdk";
const bytes = readFileSync(new URL("../contracts/tide.wasm", import.meta.url));
const mod = new WebAssembly.Module(bytes);
const val = (n) => (BigInt(n) << 32n) | 4n;
function host() {
  const entries = new Map();
  const f = new WebAssembly.Instance(mod, {
    a: {
      0: (address) => {
        assert.equal(address, 77n, "authorization required");
        return 2n;
      },
    },
    l: {
      _: (k, v, t) => {
        assert.equal(t, 1n);
        entries.set(k, v);
        return 2n;
      },
      0: (k) => BigInt(entries.has(k)),
      1: (k) => {
        assert.ok(entries.has(k), "missing position");
        return entries.get(k);
      },
      2: (k) => {
        entries.delete(k);
        return 2n;
      },
    },
  }).exports;
  return f;
}
test("Stellar SDK reads ABI and encodes market arguments", async () => {
  const spec = await contract.Spec.fromWasm(bytes);
  assert.deepEqual(
    spec
      .funcArgsToScVals("quote", {
        entry: 1235000,
        margin: 10000,
        flags: 1,
        exit: 1296750,
      })
      .map((v) => v.toXdrObject().u32),
    [1235000, 10000, 1, 1296750],
  );
  assert.equal(
    Buffer.from(
      WebAssembly.Module.customSections(mod, "contractenvmetav0")[0],
    ).toString("hex"),
    "000000000000001700000000",
  );
});
test("authorized position lifecycle in Wasm using mocked host storage", () => {
  const f = host();
  assert.equal(f.position(77n), 6n);
  assert.throws(
    () => f.open(66n, val(1235000), val(10000), val(1)),
    /authorization/,
  );
  const result = f.open(77n, val(1235000), val(10000), val(1));
  assert.equal(f.position(77n), result);
  assert.throws(() => f.open(77n, val(100), val(100), val(2)));
  assert.throws(() => f.close(66n, val(100)), /authorization/);
  assert.equal(f.close(77n, val(1296750)), (500n << 32n) | 5n);
  assert.equal(f.position(77n), 6n);
  assert.throws(() => f.close(77n, val(100)), /missing/);
});
test("all markets, directions, leverage, clipping, truncation, high-bit packing", () => {
  const f = host();
  for (let m = 0; m < 5; m++)
    for (let lev = 1; lev <= 5; lev++)
      for (let short = 0; short < 2; short++)
        for (const exit of [1, 90000, 100000, 101111, 500000, 536870911]) {
          const flags = m * 16 + short * 8 + lev,
            margin = 999999;
          const expected = Math.max(
            -margin,
            Math.min(
              margin * 1000,
              Math.trunc(
                ((exit - 100000) * lev * margin * (short ? -1 : 1)) / 100000,
              ),
            ),
          );
          const result = f.quote(...[100000, margin, flags, exit].map(val));
          assert.equal(Number(result >> 32n), expected || 0);
          f.open(77n, val(100000), val(margin), val(flags));
          assert.equal(f.close(77n, val(exit)), result);
        }
});
test("invalid marks, margin, flags and ABI tags trap", () => {
  const f = host();
  for (const args of [
    [0, 100, 1, 1],
    [1, 99, 1, 1],
    [1, 1000001, 1, 1],
    [1, 100, 0, 1],
    [1, 100, 6, 1],
    [1, 100, 81, 1],
    [1, 100, 1, 536870912],
  ])
    assert.throws(() => f.quote(...args.map(val)));
  assert.throws(() => f.quote(5n, val(100), val(1), val(1)));
});
