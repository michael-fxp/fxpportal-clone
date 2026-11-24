import type { Manual } from "./types";

/**
 * User Manual, Line library (issue #199, Addendum A4): how an admin edits the approved struggle lines of the Acceptance Letter. Text is ASD-STE100. Update this file when the Line
 * library page or its rules change.
 */
export const lineLibraryManual: Manual = {
  id: "line-library",
  title: "Line library",
  summary: "The approved problem line and fix line of each struggle. The Acceptance Letter uses only these lines.",
  lastChecked: "24 Nov 2026",
  sections: [
    {
      title: "Overview: what the Line library holds",
      lines: [
        "The closer picks up to 2 struggles for each player on the closer form.",
        "Each struggle has one row in the Line library.",
        "A row has a problem line, a fix line, a fix order group, a sort order and a status.",
        "The letter uses only these lines. It never shows the struggle name to the player.",
        "Other, in their words, is not a row. The closer writes those lines for each player.",
        "Only admins can open the Line library.",
      ],
    },
    {
      title: "Admin: edit a line",
      lines: [
        "Go to Line library in the sidebar.",
        "Find the struggle. Click Edit.",
        "Change the problem line or the fix line. Each line has 1 to 200 characters.",
        "Write each line in lower case. Do not put a full stop at the end. The letter adds the capital letter.",
        "Click Save.",
        "You cannot change the struggle name. The closer form and GHL use the name to find the struggle.",
        "You cannot add or delete a row.",
      ],
    },
    {
      title: "Admin: set the fix order",
      lines: [
        "Each fix has a group: 1 for CV and video, 2 for targeting, 3 for contacts and transparency.",
        "The letter prints the fixes in group order: group 1, then group 2, then group 3.",
        "When two fixes have the same group, the lower sort order prints first.",
        "The closer form also lists the struggles in sort order.",
      ],
    },
    {
      title: "Admin: stop or start a struggle",
      lines: [
        "To stop a struggle, click Edit. Clear Active. Click Save.",
        "The closer form does not show an inactive struggle. GHL does not fill it in.",
        "A player record that has the struggle keeps it.",
        "To start the struggle again, set Active again.",
      ],
    },
    {
      title: "What changes after an edit",
      lines: [
        "An edit applies to new letters only.",
        "A letter that the portal sent keeps its text. The portal keeps a copy of each sent letter.",
        "The portal records the time of the last edit and the admin who made it.",
      ],
    },
  ],
};
