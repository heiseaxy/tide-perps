import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { chain } from "./routes/chain.js";
import { startKeeper } from "./chain/keeper.js";
import { Problem } from "./data/store.js";
const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use((_, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api/chain", chain);
app.use(() => {
  throw new Problem(404, "Route not found.");
});
const handler: ErrorRequestHandler = (err, _, res, _next) => {
  const known = err instanceof Problem;
  if (!known) console.error(err);
  res
    .status(known ? err.status : 500)
    .json({ error: { message: known ? err.message : "Server error" } });
};
app.use(handler);
app.listen(Number(process.env.PORT || 4100), "127.0.0.1", () =>
  console.log("Tide API ready"),
);
if (process.env.KEEPER !== "off") startKeeper();
