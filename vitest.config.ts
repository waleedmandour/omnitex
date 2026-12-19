// OmniTeX — reproducible-zip determinism and timing are enforced in tests,
// so vitest must not fake timers globally or reorder deterministically-seeded suites.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
    pool: "forks",
    // Large synthetic fixtures must not leak into each other's workers.
    isolate: true,
    reporters: ["default"],
    env: {
      // R8.4.6: cite keys never depend on locale APIs.
      LC_ALL: "C",
      TZ: "UTC",
    },
  },
});
