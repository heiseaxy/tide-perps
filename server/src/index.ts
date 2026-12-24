import { fileURLToPath } from "node:url";
import express from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { fills, marks, sync } from "./chain/index.js";
import { protocols } from "./chain/history.js";
import { feed, startKeeper } from "./chain/keeper.js";
const app = express().disable("x-powered-by").set("trust proxy", "loopback"); // req.ip is the visitor behind a proxy on this machine
const historyHits = new Map<string, { n: number; reset: number }>();
app.use((_, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  next();
});
app.use("/api", (_, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/health", (_, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});
// For uptime alerts, not the host's own health check: a restart would not fix a dead feed.
app.get("/api/health/keeper", (_, res) => {
  const state = feed();
  res.status(state.ok ? 200 : 503).json(state);
});
app.get("/api/charts", (_, res) => {
  res.json({ protocols: protocols(), marks: marks(Date.now() - 2 * 86400000) });
});
app.get("/api/history/:user", async (req, res) => {
  const { user } = req.params;
  if (!StrKey.isValidEd25519PublicKey(user)) return void res.sendStatus(400);
  // Render sits behind Cloudflare, which sets this header itself. Elsewhere a visitor could fake it.
  const ip =
    (process.env.RENDER && req.get("cf-connecting-ip")) || req.ip || "unknown";
  const now = Date.now();
  const hit = historyHits.get(ip);
  if (!hit || now >= hit.reset) {
    if (historyHits.size > 5000) historyHits.clear();
    historyHits.set(ip, { n: 1, reset: now + 60_000 });
  } else if (++hit.n > 60) {
    return void res.status(429).json({ error: "Too many requests" });
  }
  const current = await sync().then(
    () => true,
    (e) => console.warn("History sync failed", String(e)),
  );
  res.json({ fills: fills(user), current: !!current });
});
app.use(
  express.static(fileURLToPath(new URL("../../client/dist", import.meta.url))),
);
app.listen(
  Number(process.env.PORT || 4100),
  process.env.HOST || "127.0.0.1",
  () => console.log("Tide API ready"),
);
startKeeper();
