// Proves the keeper on Testnet: a throwaway copy of the contract with its own feeder, and a made-up TVL
// source that jumps 25%. The keeper must open two orders, liquidate the 5x short, take profit on the
// long only once the jump is fully posted, and start a market added while it runs. About 6 minutes.
// Run: node tests/liquidation.mjs   (needs the tide-admin key and a built contract)
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Keypair } from "@stellar/stellar-sdk";
const real = JSON.parse(readFileSync("deployment.json"));
const cli = (...a) =>
  execFileSync("stellar", a, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const net = ["--network", "testnet", "--source-account", "tide-admin"];
const call = (id, ...a) =>
  cli("contract", "invoke", ...net, "--id", id, "--", ...a);
const feeder = Keypair.random();
await fetch("https://friendbot.stellar.org/?addr=" + feeder.publicKey());
const tide = cli(
  "contract",
  "deploy",
  ...net,
  "--wasm",
  "contracts/soroban/target/wasm32v1-none/release/tide_perps.wasm",
  "--",
  "--admin",
  real.admin,
  "--feeder",
  feeder.publicKey(),
  "--token",
  real.token,
)
  .split("\n")
  .at(-1);
const money = String(21000 * 1e7);
call(real.token, "mint", "--to", real.admin, "--amount", money);
call(tide, "add_market", "--slug", "lido");
call(tide, "fund", "--from", real.admin, "--amount", String(20000 * 1e7));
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
  JSON.stringify({
    ...real,
    tide,
    feeder: feeder.publicKey(),
    startLedger: sequence,
  }),
);
const keeper = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
  cwd: "server",
  env: {
    ...process.env,
    FEEDER_SECRET: feeder.secret(),
    PORT: "43122",
    DB_PATH: join(dir, "t.sqlite"),
    TVL_POLL_MS: "20000",
    TVL_SOURCE: "http://127.0.0.1:43121/",
    TIDE_DEPLOYMENT: relative(process.cwd(), join(dir, "d.json")),
  },
  stdio: "inherit",
});
let ok = false;
try {
  const state = () => JSON.parse(call(tide, "state"));
  while (state().markets[0].mark === 0) await delay(5000);
  const account = () => JSON.parse(call(tide, "account", "--user", real.admin));
  const place = (leverage, limit, take, ...long) =>
    call(
      tide,
      "open",
      ...["--user", real.admin, "--market", "0", ...long],
      ...["--leverage", leverage, "--margin", String(100 * 1e7)],
      ...["--limit", limit, "--take", take, "--stop", "0"],
    );
  place("5", "0", "0");
  place("1", String(2e8), String(1.1e8), "--long");
  let began = Date.now();
  const since = () => Math.round((Date.now() - began) / 1000) + "s";
  while (account().positions.length < 2) {
    if (Date.now() - began > 4 * 60_000) throw Error("Orders were not filled");
    await delay(5000);
  }
  console.log("both orders filled after", since());
  call(tide, "add_market", "--slug", "aave");
  level = 1.25;
  began = Date.now();
  while (Date.now() - began < 12 * 60_000) {
    await delay(10000);
    const a = account();
    if (a.positions.length) continue;
    const { fills } = await (
      await fetch("http://127.0.0.1:43122/api/history/" + real.admin)
    ).json();
    console.log("after", since(), a, fills);
    const [long, short] = fills;
    ok =
      long?.reason === "Take profit" &&
      long.exit === 1.25e8 && // not 1.1e8: the whole jump, not its first step
      short?.reason === "Liquidated" &&
      short.pnl === -10025 && // the margin and the opening fee
      state().markets[1].mark > 0;
    break;
  }
} finally {
  keeper.kill();
  source.close();
}
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
