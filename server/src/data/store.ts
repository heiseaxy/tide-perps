import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
/** An error whose message is safe to show. */
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const db = new DatabaseSync(process.env.DB_PATH || "tide.sqlite");
db.exec("PRAGMA busy_timeout=3000");
