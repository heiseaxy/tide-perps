import { test } from "node:test";
import assert from "node:assert/strict";
process.env.DB_PATH = ":memory:";
const { sample } = await import("../server/src/services/feed.ts");
test("mock transport: scalar TVL rounds to ticks, one request per cache window; bad samples fail closed", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/morpho")) return Response.json({ value: 1 });
    if (url.endsWith("/aave")) return new Response("", { status: 429 });
    assert.equal(url, "https://api.llama.fi/tvl/lido");
    return Response.json(123500075);
  });
  const [a, b] = await Promise.all([sample("lido"), sample("lido")]);
  assert.equal(a.mark, 1235001);
  assert.deepEqual(a, b);
  assert.equal(mock.mock.callCount(), 1);
  for (const id of ["morpho", "aave"])
    await assert.rejects(sample(id), { status: 503 });
});
