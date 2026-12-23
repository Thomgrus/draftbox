// Applies the migrations of db/drizzle that a database has not seen yet, to
// a Postgres started on this machine. Elsewhere, mise run migrate does it.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as applyMigrations } from "drizzle-orm/node-postgres/migrator";

export async function migrate(url: string): Promise<void> {
  const database = drizzle(url);
  try {
    await applyMigrations(database, { migrationsFolder: "db/drizzle" });
  } finally {
    await database.$client.end();
  }
}
