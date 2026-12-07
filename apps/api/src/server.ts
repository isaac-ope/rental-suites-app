import { join } from "node:path";
import { buildServer } from "./app.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";

/**
 * The database lives beside the API by default. Set DATABASE_URL to move it
 * (a persistent volume in production, ":memory:" in a test or a preview).
 */
const databasePath = process.env.DATABASE_URL ?? join(process.cwd(), "data", "rental-suites.sqlite");

const server = await buildServer({ databasePath });

await server.listen({ port, host });
server.log.info(`Rent & Suites API listening on :${port} — database at ${databasePath}`);

async function shutdown(signal: string) {
  server.log.info(`${signal} received — closing the database cleanly`);
  await server.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));