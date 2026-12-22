import { DatabaseSync } from "node:sqlite";
export const db = new DatabaseSync(process.env.DB_PATH || "tide.sqlite");
db.exec("PRAGMA busy_timeout=3000");
