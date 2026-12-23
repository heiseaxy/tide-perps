// Proves the keeper on Testnet: a throwaway copy of the contract, a made-up TVL source that jumps
// 25%, a 5x short that must be liquidated, and a market added while it runs. Takes about 9 minutes, because the contract
// spaces out updates. Run: node tests/liquidation.mjs   (needs the tide-admin key)
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const real = JSON.parse(readFileSync("deployment.json"));
const cli = (...a) =>
  execFileSync("stellar", a, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const net = ["--network", "testnet", "--source-account", "tide-admin"];
const call = (id, ...a) =>
  cli("contract", "invoke", ...net, "--id", id, "--", ...a);
const hash = cli(
  "contract",
  "info",
  "hash",
  "--network",
  "testnet",
  "--id",
  real.tide,
);
const tide = cli(
  "contract",
  "deploy",
  ...net,
  "--wasm-hash",
  hash,
  "--",
  "--admin",
  real.admin,
  "--feeder",
  real.feeder,
  "--token",
  real.token,
)
  .split("\n")
  .at(-1);
const money = String(2000 * 1e7);
call(real.token, "mint", "--to", real.admin, "--amount", money);
call(tide, "add_market", "--slug", "lido");
call(tide, "fund", "--from", real.admin, "--amount", String(1000 * 1e7));
call(tide, "deposit", "--user", real.admin, "--amount", String(1000 * 1e7));
console.log("test copy", tide);
let level = 1;
const source = createServer((_, res) =>
  res.end(String(Math.round(1e10 * level))),
).listen(43121);
const dir = mkdtempSync(join(tmpdir(), "tide-liq-"));
const { sequence } = await (
  await fetch("https://soroban-testnet.stellar.org", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}',
  })
)
  .json()
  .then((r) => r.result);
writeFileSync(
  join(dir, "d.json"),
  JSON.stringify({ ...real, tide, startLedger: sequence }),
);
const keeper = spawn(
  process.execPath,
  ["--env-file=.env", "--import", "tsx", "src/index.ts"],
  {
    cwd: "server",
    env: {
      ...process.env,
      PORT: "43122",
      DB_PATH: join(dir, "t.sqlite"),
      TVL_POLL_MS: "20000",
      TVL_SOURCE: "http://127.0.0.1:43121/",
      TIDE_DEPLOYMENT: relative(process.cwd(), join(dir, "d.json")),
    },
    stdio: "inherit",
  },
);
let ok = false;
try {
  const state = () => JSON.parse(call(tide, "state"));
  while (state().markets[0].mark === 0) await delay(5000);
  console.log(
    "opened",
    call(
      tide,
      "open",
      "--user",
      real.admin,
      "--market",
      "0",
      "--leverage",
      "5",
      "--margin",
      String(100 * 1e7),
      "--limit",
      "0",
    ),
  );
  call(tide, "add_market", "--slug", "aave");
  level = 1.25;
  const began = Date.now();
  while (Date.now() - began < 14 * 60_000) {
    await delay(15000);
    const a = JSON.parse(call(tide, "account", "--user", real.admin));
    if (a.positions.length) continue;
    const { fills } = await (
      await fetch("http://127.0.0.1:43122/api/history/" + real.admin)
    ).json();
    console.log(
      "after",
      Math.round((Date.now() - began) / 1000) + "s",
      a,
      fills[0],
    );
    ok =
      fills[0]?.reason === "Liquidated" &&
      fills[0].pnl === -10000 &&
      state().markets[1].mark > 0;
    break;
  }
} finally {
  keeper.kill();
  source.close();
}
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
