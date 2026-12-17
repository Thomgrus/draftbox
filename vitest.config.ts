import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // archunit registers its toPassAsync matcher on the global expect at import time.
    globals: true,
  },
});
