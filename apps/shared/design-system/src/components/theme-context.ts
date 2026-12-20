import { createContext } from "react";
import type { ThemePreference } from "./theme-preference";

/** The theme state `ThemeProvider` (./theme.tsx) shares with the toggle and the selector (./theme-selector.tsx). */
export const ThemeContext = createContext<{ preference: ThemePreference; /** The theme on screen right now (a System preference resolved). */ resolved: "light" | "dark"; setPreference: (value: ThemePreference) => void; setLock: (value: "light" | "dark" | null) => void } | null>(null);
