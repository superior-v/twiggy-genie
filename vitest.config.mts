import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Unit tests never talk to a database. This placeholder only lets files
    // that import the database client load; any real query would fail loudly.
    env: { DATABASE_URL: "postgresql://unit:tests@localhost/never-used" },
  },
});
