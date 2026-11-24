import { canMoveCv, CV_STORED_STATUSES } from "../src/lib/cv";
import type { CvActor, CvStatus, CvStoredStatus } from "../src/lib/cv";

/**
 * Made-up data for the CV Review manual screenshots (plan 0102). Pure, so tests can check it. One fake player per CV status (and one with no CV yet),
 * each with a contact of the local GHL read stub (`video:stub --manual-cv`) and a path of moves that `canMoveCv` allows. Every email is @example.test.
 */
export type ManualCvPlayer = { status: CvStatus; slug: string; accountId: string; contactId: string; email: string; firstName: string; lastName: string };

const NAMES: Record<CvStatus, [string, string]> = {
  not_started: ["Ava", "Sample"], own_check: ["Ben", "Example"], own_failed: ["Carla", "Test"], form_sent: ["Dan", "Placeholder"],
  for_review: ["Eva", "Demo"], ready_for_player: ["Finn", "Sample"], revision_requested: ["Gia", "Example"], approved: ["Hugo", "Test"],
};

export const MANUAL_CV_PLAYERS: readonly ManualCvPlayer[] = (["not_started", ...CV_STORED_STATUSES] as CvStatus[]).map(status => {
  const slug = status.replaceAll("_", "-"), [firstName, lastName] = NAMES[status];
  return { status, slug, accountId: `manual-cv-${slug}`, contactId: `manual-cv-${slug}`, email: `manual-cv-${slug}@example.test`, firstName, lastName };
});
export const manualCvPlayer = (status: CvStatus) => MANUAL_CV_PLAYERS.find(player => player.status === status)!;

export type ManualCvMove = { actor: CvActor; from: CvStatus; to: CvStoredStatus; note?: string; file?: boolean };
const own: ManualCvMove[] = [{ actor: "player", from: "not_started", to: "own_check", file: true }];
const form: ManualCvMove[] = [{ actor: "player", from: "not_started", to: "form_sent" }, { actor: "admin", from: "form_sent", to: "for_review" }, { actor: "admin", from: "for_review", to: "ready_for_player", file: true }];

/** The moves that bring each seeded player to its status, oldest first. */
export const MANUAL_CV_PATHS: Record<CvStoredStatus, ManualCvMove[]> = {
  own_check: own,
  own_failed: [...own, { actor: "admin", from: "own_check", to: "own_failed", note: "Some pages are blurry or cut off. Upload a clearer copy." }],
  form_sent: form.slice(0, 1),
  for_review: form.slice(0, 2),
  ready_for_player: form,
  revision_requested: [...form, { actor: "player", from: "ready_for_player", to: "revision_requested", note: "Please add my new club, Example FC, from this season." }],
  approved: [...form, { actor: "player", from: "ready_for_player", to: "approved" }],
};

/** True when every path starts at not_started, chains, ends at its status and uses only moves that `canMoveCv` allows (or the legacy own_check seed move). */
export const manualCvPathsValid = () => CV_STORED_STATUSES.every(status => {
  const path = MANUAL_CV_PATHS[status];
  return path[0]?.from === "not_started" && path.at(-1)?.to === status && path.every((move, index) => (canMoveCv(move.actor, move.from, move.to) || (move.from === "not_started" && move.to === "own_check")) && (index === 0 || path[index - 1]!.to === move.from));
});

/** A one-page PDF with a made-up CV (no real data), built by hand so no binary is in the repo. */
export function samplePdf(name: string): Uint8Array {
  const lines = [[24, `${name}`], [12, "Made-up sample CV for the portal manual"], [12, ""], [14, "Player profile"], [11, "Position: Central midfielder"], [11, "Date of birth: 1 January 2006"], [11, "Club: Example FC (sample)"],
    [12, ""], [14, "Career"], [11, "2022 to 2024: Sample Academy U19"], [11, "2024 to now: Example FC"], [12, ""], [14, "Contact"], [11, "player@example.test"]] as const;
  const escape = (text: string) => text.replace(/[\\()]/g, match => `\\${match}`);
  let y = 760;
  const stream = ["BT", ...lines.flatMap(([size, text]) => { y -= size + 10; return text ? [`/F1 ${size} Tf 1 0 0 1 64 ${y} Tm (${escape(text)}) Tj`] : []; }), "ET"].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const offset = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}
