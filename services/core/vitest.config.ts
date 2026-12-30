import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Use forks pool so Vitest runs tests in a Node child process
    // without requiring the native Rollup/Vite bundler pipeline.
    pool: "forks",
    poolOptions: {
      forks: {
        singleFork: false,
      },
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json"],
    },
  },
});
