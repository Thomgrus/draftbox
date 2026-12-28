import { beforeAll, inject } from "vitest";

// Each file of tests finds the tables of the application empty, whatever ran
// before it. Stryker runs a file hundreds of times on one database: what each
// run leaves would add up to a limit of the application, and the file would
// fail from then on whatever the mutant.
beforeAll(async () => {
  // Loaded after the file, which may instrument it first.
  const { Client } = await import("pg");
  const database = new Client({ connectionString: inject("databaseUrl") });
  await database.connect();
  await database.query(`DO $$ BEGIN EXECUTE (
    SELECT 'TRUNCATE ' || string_agg(quote_ident(tablename), ', ')
      FROM pg_tables WHERE schemaname = 'public'
  ); END $$`);
  await database.end();
});
