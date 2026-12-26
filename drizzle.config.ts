import { defineConfig } from "drizzle-kit";

// What drizzle-kit generate reads to write a migration. They are applied by
// mise run migrate, through the application's own code.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/adapters/postgres/schema.ts",
  out: "./db/drizzle",
});
