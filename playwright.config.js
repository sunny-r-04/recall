// @ts-check
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "./tests",
  timeout: 20000,
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    browserName: "chromium",
    viewport: { width: 1100, height: 800 },
  },
});
