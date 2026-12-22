import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { makeWallet } from "./fixtures.js";
import type { Wallet } from "./model.js";
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const db = new DatabaseSync(process.env.DB_PATH || "tide.sqlite");
db.exec(
  `PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS wallets(key TEXT PRIMARY KEY, data TEXT NOT NULL)`,
);
const key = (s: string) => createHash("sha256").update(s).digest("hex");
export function create() {
  const token = randomBytes(32).toString("hex");
  const template = db
    .prepare("SELECT data FROM wallets WHERE key=?")
    .get("starter");
  const fresh = makeWallet();
  if (template) {
    const demo: Wallet = JSON.parse(String(template.data));
    fresh.available = demo.available;
    fresh.positions = demo.positions.map((p, i) => ({
      ...p,
      id: fresh.positions[i].id,
      opened: fresh.positions[i].opened,
    }));
  }
  db.prepare("INSERT INTO wallets VALUES(?,?)").run(
    key(token),
    JSON.stringify(fresh),
  );
  return token;
}
export function read(token: string): Wallet {
  const row = db
    .prepare("SELECT data FROM wallets WHERE key=?")
    .get(key(token));
  if (!row)
    throw new Problem(401, "Demo session not found. Start a new wallet.");
  return JSON.parse(String(row.data));
}
export function change(
  token: string,
  revision: number,
  fn: (w: Wallet) => void,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const wallet = read(token);
    if (wallet.revision !== revision)
      throw new Problem(
        409,
        "Desk changed. Review the updated quote and retry.",
      );
    fn(wallet);
    wallet.revision++;
    db.prepare("UPDATE wallets SET data=? WHERE key=?").run(
      JSON.stringify(wallet),
      key(token),
    );
    db.exec("COMMIT");
    return wallet;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function seed() {
  const demo = makeWallet();
  db.prepare("INSERT OR IGNORE INTO wallets VALUES(?,?)").run(
    "starter",
    JSON.stringify(demo),
  );
  console.log(
    "Demo template ready:",
    demo.markets.map((m) => m.id).join(", "),
    "; existing wallets unchanged.",
  );
}
