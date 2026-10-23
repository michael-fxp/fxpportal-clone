import type { Decorator, Preview } from "@storybook/react-vite";
import { ThemeProvider } from "../src/components/theme";
import type { ThemePreference } from "../src/components/theme-preference";
import "../src/styles/index.css";
import "../src/stories/stories.css";

// Light, Dark and System come from the toolbar. ThemeProvider sets data-theme on <html>, the same attribute the portal and the preview page use.
const withTheme: Decorator = (Story, context) => {
  const theme = (context.globals.theme ?? "light") as ThemePreference;
  return (
    <ThemeProvider key={theme} initialPreference={theme}>
      <div className="storybook-canvas">
        <Story />
      </div>
    </ThemeProvider>
  );
};

const preview: Preview = {
  decorators: [withTheme],
  globalTypes: {
    theme: {
      description: "Colour theme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
          { value: "system", title: "System" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  parameters: {
    layout: "padded",
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    a11y: { test: "error" },
    options: { storySort: { order: ["Foundations", "Actions", "Forms", "Choices", "Navigation", "Feedback", "Overlays", "Data", "Dashboard", "Charts", "Boards", "People", "Widgets", "Onboarding", "Sign-in"] } },
  },
};

export default preview;
