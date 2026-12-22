#!/usr/bin/env bash
set -euo pipefail
base=http://127.0.0.1:4100/api
curl -fsS "$base/health"
curl -fsS http://127.0.0.1:5173/ | grep -o '<title>[^<]*'
curl -fsS http://127.0.0.1:5173/api/health
TOKEN=$(curl -fsS -X POST "$base/session" | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
req(){ curl -fsS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$base/$@"; }
summary(){ node -pe 'const s=JSON.parse(require("fs").readFileSync(0));JSON.stringify({rev:s.revision,markets:s.markets.length,lido:s.markets[0].mark,freeCents:s.available,open:s.positions.length,pnl:s.positions[0]?.pnl,realized:s.history[0]?.pnl})'; }
req state | summary
order=$(req orders -d '{"revision":0,"market":"lido","margin":10000,"side":"long","leverage":1}')
summary <<< "$order"
id=$(node -pe 'JSON.parse(require("fs").readFileSync(0)).positions[0].id' <<< "$order")
req move -d '{"revision":1,"market":"lido","bps":500}' | summary
req close -d "{\"revision\":2,\"id\":\"$id\"}" | summary
curl -sS -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$base/feed" -d '{"revision":3,"market":"lido","mode":"snapshot"}' | node -pe 'const s=JSON.parse(require("fs").readFileSync(0));s.error||{mode:s.markets[0].mode,mark:s.markets[0].mark,samples:s.markets[0].bars.length}'
