import type { StorybookConfig } from "@storybook/react-vite";
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";

const config: StorybookConfig = {
  stories: ["../src/stories/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: { name: "@storybook/react-vite", options: {} },
  core: { disableTelemetry: true },
  viteFinal: async config =>
    mergeConfig(config, {
      // The preview app's vite.config.ts sets its own root and multi-page inputs; Storybook builds from the package root.
      root: fileURLToPath(new URL("..", import.meta.url)),
      build: { rollupOptions: { input: undefined } },
    }),
};

export default config;
