import { fileURLToPath } from "node:url";
import express from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { fills, marks, sync } from "./chain/index.js";
import { protocols } from "./chain/history.js";
import { startKeeper } from "./chain/keeper.js";
const app = express().disable("x-powered-by");
app.use("/api", (_, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/charts", (_, res) => {
  res.json({ protocols: protocols(), marks: marks(Date.now() - 2 * 86400000) });
});
app.get("/api/history/:user", async (req, res) => {
  const { user } = req.params;
  if (!StrKey.isValidEd25519PublicKey(user)) return void res.sendStatus(400);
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
