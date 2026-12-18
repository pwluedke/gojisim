import { defineConfig } from "vitest/config";

// The view-leak check is on in this package's tests (Dec 18; production never turns it on).
export default defineConfig({
  test: { setupFiles: ["./src/testkit/leakCheck.setup.ts"] },
});
