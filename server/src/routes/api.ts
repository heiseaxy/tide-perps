import { Router } from "express";
import { z } from "zod";
import { create, read, change, Problem } from "../data/store.js";
import { symbols } from "../data/model.js";
import { simulated } from "../data/fixtures.js";
import { view, open, close, reprice, market } from "../services/trade.js";
import { observedUSD } from "../data/observations.js";
import { sample } from "../services/feed.js";
export const api = Router();
const revision = z.int().nonnegative();
const symbol = z.enum(symbols);
api.get("/health", (_, res) =>
  res.json({ ok: true, engine: "soroban-wasm-local" }),
);
api.post("/session", (_, res) => res.status(201).json({ token: create() }));
api.use((req, res, next) => {
  const match = /^Bearer ([0-9a-f]{64})$/.exec(req.get("Authorization") || "");
  if (!match) throw new Problem(401, "Demo wallet required.");
  res.locals.token = match[1];
  next();
});
api.get("/state", (_, res) => res.json(view(read(res.locals.token))));
api.post("/orders", (req, res) => {
  const { revision: r, ...order } = z
    .strictObject({
      revision,
      market: symbol,
      side: z.enum(["long", "short"]),
      margin: z.int().min(100).max(1000000),
      leverage: z.int().min(1).max(5),
    })
    .parse(req.body);
  res
    .status(201)
    .json(view(change(res.locals.token, r, (w) => open(w, order))));
});
api.post("/close", (req, res) => {
  const { id, revision: r } = z
    .strictObject({ revision, id: z.uuid() })
    .parse(req.body);
  res.json(view(change(res.locals.token, r, (w) => close(w, id))));
});
api.post("/move", (req, res) => {
  const {
    market: id,
    bps,
    revision: r,
  } = z
    .strictObject({
      revision,
      market: symbol,
      bps: z
        .int()
        .min(-9000)
        .max(9000)
        .refine((n) => n !== 0),
    })
    .parse(req.body);
  res.json(
    view(
      change(res.locals.token, r, (w) => {
        const m = market(w, id);
        if (m.mode === "snapshot")
          throw new Problem(409, "Snapshots cannot be moved manually.");
        reprice(w, m, Math.round((m.mark * (10000 + bps)) / 10000), Date.now());
      }),
    ),
  );
});
api.post("/feed", async (req, res) => {
  const {
    market: id,
    mode,
    revision: r,
  } = z
    .strictObject({
      revision,
      market: symbol,
      mode: z.enum(["demo", "snapshot", "scenario"]),
    })
    .parse(req.body);
  const token = res.locals.token,
    current = read(token);
  if (current.revision !== r)
    throw new Problem(409, "Quote changed. Please retry.");
  if (
    (mode !== "snapshot" || market(current, id).mode !== mode) &&
    current.positions.some((p) => p.market === id)
  )
    throw new Problem(
      409,
      "Close this market’s positions before switching feeds.",
    );
  const point =
    mode === "snapshot"
      ? await sample(id)
      : mode === "scenario"
        ? { mark: Math.round(observedUSD[id] / 100), asOf: Date.now() }
        : null;
  res.json(
    view(
      change(token, r, (w) => {
        const m = market(w, id);
        if (!point) Object.assign(m, simulated(id));
        else if (mode === "snapshot" && m.mode === "snapshot")
          reprice(w, m, point.mark, point.asOf);
        else {
          const { mark, asOf } = point;
          Object.assign(m, {
            mark,
            asOf,
            mode,
            bars: [{ time: asOf, o: mark, h: mark, l: mark, c: mark }],
          });
        }
      }),
    ),
  );
});
