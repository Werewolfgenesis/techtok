import "server-only";
import { Pool } from "pg";

const globalDb = globalThis as typeof globalThis & { techtokPool?: Pool };

export function database() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required. See .env.example.");
  }
  globalDb.techtokPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  return globalDb.techtokPool;
}
