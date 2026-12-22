import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const dir = mkdtempSync(join(tmpdir(), "tide-test-"));
const base = "http://127.0.0.1:43119/api";
let server;
async function start() {
  server = spawn(process.execPath, ["--import", "tsx", "server/src/index.ts"], {
    env: {
      ...process.env,
      PORT: "43119",
      KEEPER: "off",
      DB_PATH: join(dir, "test.sqlite"),
    },
    stdio: "inherit",
  });
  for (let i = 0; i < 80; i++) {
    await delay(50);
    if (server.exitCode !== null) throw Error("Server exited");
    try {
      if ((await fetch(base + "/health")).ok) return;
    } catch {}
  }
  throw Error("Timeout");
}
async function stop() {
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
}
before(start);
after(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});
async function api(path, token, body, status = 200) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, status, data.error?.message);
  if (status >= 400) assert.ok(data.error.message);
  return data;
}
const session = async () => (await api("/session", null, {}, 201)).token;
const order = {
  market: "lido",
  margin: 10000,
  side: "long",
  leverage: 1,
  revision: 0,
};
test("Lido $100 long +5%, conflict protection, close and restart persistence", async () => {
  const token = await session();
  const a = await api("/orders", token, order, 201);
  assert.equal(a.available, 940000);
  assert.equal(a.positions[0].entry, 141000000);
  await api("/orders", token, order, 409);
  const b = await api("/move", token, {
    market: "lido",
    bps: 500,
    revision: 1,
  });
  assert.equal(b.positions[0].pnl, 500);
  const c = await api("/close", token, { id: a.positions[0].id, revision: 2 });
  assert.equal(c.available, 950500);
  assert.equal(c.history[0].pnl, 500);
  await stop();
  await start();
  assert.deepEqual(await api("/state", token), c);
  await api("/close", token, { id: a.positions[0].id, revision: 3 }, 404);
});
test("short profit, leveraged loss and liquidation, isolated sessions", async () => {
  const token = await session(),
    other = await session();
  const state = await api(
    "/orders",
    token,
    { ...order, side: "short", leverage: 5 },
    201,
  );
  await api("/close", other, { id: state.positions[0].id, revision: 0 }, 404);
  const b = await api("/move", token, {
    market: "lido",
    bps: -1000,
    revision: 1,
  });
  assert.equal(b.positions[0].pnl, 5000);
  const c = await api("/move", token, {
    market: "lido",
    bps: 5000,
    revision: 2,
  });
  assert.equal(c.history[0].reason, "Liquidated");
  assert.equal(c.history[0].pnl, -10000);
  assert.equal(c.available, 940000);
  assert.equal((await api("/state", other)).available, 950000);
});
test("validation and feed isolation", async () => {
  await api("/state", "", undefined, 401);
  const token = await session();
  for (const bad of [
    { margin: 1.5 },
    { side: "up" },
    { leverage: 9 },
    { entry: 10 },
    { market: "fake" },
  ])
    await api("/orders", token, { ...order, ...bad }, 400);
  await api("/orders", token, { ...order, margin: 1000000 }, 422);
  await api(
    "/feed",
    token,
    { market: "aave", mode: "snapshot", revision: 0 },
    409,
  );
  assert.equal((await api("/state", token)).revision, 0);
});
test("saved observation starts a new series; positions cannot cross feeds", async () => {
  const token = await session();
  const market = "lido";
  const s = await api("/feed", token, {
    market,
    mode: "scenario",
    revision: 0,
  });
  assert.equal(s.markets[0].bars.length, 1);
  assert.equal(s.markets[0].mark, 140596498);
  await api("/orders", token, { ...order, revision: 1 }, 201);
  await api("/feed", token, { market, mode: "demo", revision: 2 }, 409);
  const m = await api("/move", token, { market, bps: 500, revision: 2 });
  assert.equal(m.markets[0].bars.length, 2);
  assert.equal(m.positions[0].pnl, 500);
});
