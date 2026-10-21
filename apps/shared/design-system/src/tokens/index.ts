/** Semantic values sampled from the final active light/gold onboarding theme. */
export const tokens = {
  color: {
    canvas: "#f5f6f8", surface: "#ffffff", surfaceSubtle: "#f8fafc", text: "#17191c",
    textSecondary: "#344054", muted: "#667085", border: "#d8dfeb", borderStrong: "#cbd5e4",
    action: "#cda249", actionHover: "#c2983e", actionPressed: "#b48930", actionText: "#211a0c",
    accent: "#916b1a", focus: "#b1852e", error: "#b42336", errorSurface: "#fff5f5",
    success: "#067647", goldSurface: "#fff4d9", disabled: "#eef1f5",
  },
  typography: { family: 'Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif', size: "15px", lineHeight: 1.5 },
  spacing: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "20px", 6: "24px", 8: "32px" },
  radius: { field: "16px", control: "12px", card: "24px", pill: "999px" },
  shadow: { card: "0 18px 50px #24324c0b", popover: "0 12px 32px #26375224", focus: "0 0 0 3px #cda24920" },
  breakpoint: { mobile: "540px", tablet: "760px", desktop: "1180px" },
} as const;
export type DesignTokens = typeof tokens;
