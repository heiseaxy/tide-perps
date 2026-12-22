import { Router } from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { Problem } from "../data/store.js";
import { fills, marks, sync } from "../chain/index.js";
import { history } from "../chain/history.js";
import { status } from "../chain/keeper.js";
// Read-only helpers for the Testnet desk. Balances and trades go straight to the contract.
export const chain = Router();
chain.get("/charts", (_, res) =>
  res.json({
    daily: history(),
    marks: marks(Date.now() - 7 * 86400000),
    keeper: status,
  }),
);
chain.get("/history/:user", async (req, res) => {
  if (!StrKey.isValidEd25519PublicKey(req.params.user))
    throw new Problem(400, "Not a Stellar address.");
  let current = true;
  await sync().catch((e) => {
    current = false;
    console.warn("History sync failed", String(e));
  });
  res.json({ fills: fills(req.params.user), current });
});
