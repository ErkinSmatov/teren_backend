import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts", "lib/**/*.test.ts"],
    env: { CONNECT_HASH_SECRET: "test-connect-hash-secret-0123456789abcdef" },
    server: { deps: { inline: ["convex-test"] } },
  },
});
