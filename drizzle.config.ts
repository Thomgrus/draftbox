import { defineConfig } from "drizzle-kit";

const { DATABASE_URL: url } = process.env;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/adapters/postgres/schema.ts",
  out: "./db/drizzle",
  // Only applying migrations needs a database; writing one does not.
  ...(url === undefined ? {} : { dbCredentials: { url } }),
});
