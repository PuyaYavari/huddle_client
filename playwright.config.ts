// End-to-end tests of the desktop app (client 0004 decision 20): the built app (npm run build:app)
// against a real host on localhost. Run: npx playwright test
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
});
