import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile();
const alias = process.env.STELLAR_IDENTITY;
if (!alias || !/^[\w-]{1,32}$/.test(alias))
  throw Error("Set STELLAR_IDENTITY to a funded Testnet CLI identity name");
execFileSync(
  "stellar",
  [
    "contract",
    "deploy",
    "--network",
    "testnet",
    "--source-account",
    alias,
    "--wasm",
    "tide.wasm",
  ],
  { stdio: "inherit" },
);
