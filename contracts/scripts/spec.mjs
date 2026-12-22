// Saves both contracts' interfaces so the client and server need no network call to load them.
import { readFileSync, writeFileSync } from "node:fs";
import { contract } from "@stellar/stellar-sdk";
const dir = "soroban/target/wasm32v1-none/release/";
const out = {};
for (const [name, file] of [["tide", "tide_perps"], ["token", "tide_tusd"]]) {
  const spec = await contract.Spec.fromWasm(readFileSync(dir + file + ".wasm"));
  out[name] = spec.entries.map((e) => (typeof e.toXDR === "function" ? e : e.toXdrObject()).toXDR("base64"));
}
writeFileSync("spec.json", JSON.stringify(out) + "\n");
console.log("spec.json:", out.tide.length, "+", out.token.length, "entries");
