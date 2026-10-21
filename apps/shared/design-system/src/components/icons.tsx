import type { SVGProps } from "react";

export type IconName = "dashboard" | "players" | "assets" | "requests" | "partners" | "messages" | "settings" | "users" | "workspaces" | "bell" | "search" | "collapse" | "chevron" | "plus" | "menu" | "close" | "opportunities";

const paths: Record<IconName, string> = {
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  players: "M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-3A3.5 3.5 0 0 0 6 17.5V19M11 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM20 19v-1a3 3 0 0 0-2-2.8M16 5.2a3 3 0 0 1 0 5.6",
  assets: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 14l3-3 3 3 2-2 3 3M9 9.5h.01",
  requests: "M7 4h10a1 1 0 0 1 1 1v15l-3-2-3 2-3-2-3 2V5a1 1 0 0 1 1-1ZM9 9h6M9 13h4",
  partners: "M8 12l3 3 5-6M4 12a8 8 0 1 0 16 0 8 8 0 0 0-16 0",
  messages: "M5 6h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H11l-4 3.5V16H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14 3h-4l-.6 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2L10 21h4l.6-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z",
  users: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20a8 8 0 0 1 16 0",
  workspaces: "M12 4 3 8.5 12 13l9-4.5ZM3 12.5 12 17l9-4.5M3 16.5 12 21l9-4.5",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15ZM10 20a2 2 0 0 0 4 0",
  search: "m20 20-4.5-4.5M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
  collapse: "M4 5h16v14H4zM9 5v14",
  chevron: "m7 10 5 5 5-5",
  plus: "M12 5v14M5 12h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "m6 6 12 12M18 6 6 18",
  opportunities: "M5 19V9m7 10V5m7 14v-7",
};

/** Small stroke icon set used by the shell and dashboard. Decorative unless given an aria-label. */
export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden={props["aria-label"] ? undefined : true} focusable="false" {...props}>
      <path d={paths[name]} />
    </svg>
  );
}
