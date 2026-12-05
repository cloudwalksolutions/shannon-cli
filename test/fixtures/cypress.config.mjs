import react from "@vitejs/plugin-react";
import { defineConfig } from "cypress";

export default defineConfig({
  video: false,
  screenshotOnRunFailure: false,
  e2e: { specPattern: "cypress-e2e/*.cy.js", supportFile: false },
  component: {
    specPattern: "cypress-component/*.cy.jsx",
    supportFile: false,
    indexHtmlFile: "cypress-component/index.html",
    devServer: { framework: "react", bundler: "vite", viteConfig: { plugins: [react()] } },
  },
});
