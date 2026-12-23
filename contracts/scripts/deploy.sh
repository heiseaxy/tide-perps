#!/usr/bin/env bash
# Build and deploy a fresh exchange to Stellar Testnet, keeping the test dollar if there is one. Writes ../deployment.json (public IDs only).
# Keys: the admin lives in the system keychain as "tide-admin"; the feeder's secret goes to server/.env.
set -euo pipefail
cd "$(dirname "$0")/../soroban"
root=../..
net="--network testnet"
q() { stellar "$@" 2>/dev/null; }

stellar keys address tide-admin >/dev/null 2>&1 ||
  stellar keys generate tide-admin $net --fund --secure-store
touch "$root/server/.env" && chmod 600 "$root/server/.env"
if ! grep -q '^FEEDER_SECRET=' "$root/server/.env"; then
  node --input-type=module -e 'import {Keypair} from "@stellar/stellar-sdk";import {appendFileSync} from "node:fs";
    const k=Keypair.random();appendFileSync(process.argv[1],`FEEDER_SECRET=${k.secret()}\n`)' "$root/server/.env"
fi
feeder=$(cd "$root/server" && node --env-file=.env --input-type=module -e 'import {Keypair} from "@stellar/stellar-sdk";console.log(Keypair.fromSecret(process.env.FEEDER_SECRET).publicKey())')
curl -s -o /dev/null "https://friendbot.stellar.org/?addr=$feeder" || true
admin=$(q keys address tide-admin)

stellar contract build --optimize >/dev/null 2>&1 || stellar contract build
wasm=target/wasm32v1-none/release
start=$(curl -s -X POST -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' https://soroban-testnet.stellar.org | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.sequence')
token=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).token' "$root/deployment.json" 2>/dev/null || true)
[ -n "$token" ] || token=$(stellar contract deploy $net --source-account tide-admin --wasm $wasm/tide_tusd.wasm -- --admin "$admin" | tail -1)
tide=$(stellar contract deploy $net --source-account tide-admin --wasm $wasm/tide_perps.wasm -- --admin "$admin" --feeder "$feeder" --token "$token" | tail -1)
for slug in lido aave morpho uniswap ethena; do
  stellar contract invoke $net --source-account tide-admin --id "$tide" -- add_market --slug "$slug" >/dev/null
done
pool=20000000000000 # $2,000,000 of test money
stellar contract invoke $net --source-account tide-admin --id "$token" -- mint --to "$admin" --amount $pool >/dev/null
stellar contract invoke $net --source-account tide-admin --id "$tide" -- fund --from "$admin" --amount $pool >/dev/null
node -e 'const [,f,tide,token,admin,feeder,s]=process.argv;require("fs").writeFileSync(f,JSON.stringify({network:"testnet",tide,token,admin,feeder,startLedger:+s},null,2)+"\n")' "$root/deployment.json" "$tide" "$token" "$admin" "$feeder" "$start"
(cd .. && node scripts/spec.mjs)
cat "$root/deployment.json"
