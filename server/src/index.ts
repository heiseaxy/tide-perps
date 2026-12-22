import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { ZodError } from "zod";
import { api } from "./routes/api.js";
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
app.use(express.json({ limit: "4kb" }));
app.use("/api/chain", chain);
app.use("/api", api);
app.use(() => {
  throw new Problem(404, "Route not found.");
});
const handler: ErrorRequestHandler = (err, _, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        message: `Invalid ${err.issues[0].path.join(".") || "request"}: ${err.issues[0].message}`,
      },
    });
    return;
  }
  const status =
    err instanceof Problem
      ? err.status
      : err.type === "entity.parse.failed"
        ? 400
        : err.type === "entity.too.large"
          ? 413
          : 500;
  if (status === 500) console.error(err);
  res.status(status).json({
    error: {
      message:
        err instanceof Problem
          ? err.message
          : status === 500
            ? "Server error"
            : "Invalid JSON payload",
    },
  });
};
app.use(handler);
app.listen(Number(process.env.PORT || 4100), "127.0.0.1", () =>
  console.log("Tide API ready"),
);
if (process.env.KEEPER !== "off") startKeeper();
