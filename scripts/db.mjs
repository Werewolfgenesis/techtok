import { readFile, readdir } from "node:fs/promises";
import pg from "pg";

const command = process.argv[2];
if (!["migrate", "seed", "seed-interview"].includes(command)) {
  throw new Error("Usage: node scripts/db.mjs migrate|seed|seed-interview");
}
if (!process.env.DATABASE_URL) {
  throw new Error("Copy .env.example to .env.local or set DATABASE_URL.");
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query("SELECT pg_advisory_xact_lock(54721, 1)");
  if (command === "migrate") {
    await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
    const folder = new URL("../db/migrations/", import.meta.url);
    const files = (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort();
    const { rows } = await db.query("SELECT filename FROM schema_migrations");
    const applied = new Set(rows.map(({ filename }) => filename));

    for (const file of files) {
      if (applied.has(file)) continue;
      await db.query(await readFile(new URL(file, folder), "utf8"));
      await db.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
      console.log(`Applied ${file}`);
    }
  } else if (command === "seed") {
    await db.query(await readFile(new URL("../db/seed.sql", import.meta.url), "utf8"));
    await db.query(await readFile(new URL("../db/interview-seed.sql", import.meta.url), "utf8"));
  } else {
    await db.query(await readFile(new URL("../db/interview-seed.sql", import.meta.url), "utf8"));
  }
  await db.query("COMMIT");
  console.log(`Database ${command} complete.`);
} catch (error) {
  await db.query("ROLLBACK");
  throw error;
} finally {
  await db.end();
}
