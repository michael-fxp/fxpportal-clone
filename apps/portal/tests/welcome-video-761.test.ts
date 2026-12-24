import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PaymentSettingsCard, paymentSavePayload } from "../src/components/payment-settings-card";
import { WATCH_LABEL, WelcomeVideoCard } from "../src/components/welcome-video";
import { playerEmbedUrl, videoEmbedUrl, welcomeLinkUrl } from "../src/lib/video-link";
import { readWelcomeVideoUrl } from "../src/server/player-tasks";
import { paymentSettingsRoute, readPaymentSettings } from "../src/server/payment-flow";
import type { PaymentSettings } from "../src/server/payment-flow";
import { unpaidHome } from "../src/server/unpaid-home";
import { closeWelcomeVideo, readWelcomeVideo } from "../src/server/welcome-video";
import { openPortalDb } from "./portal-db";

/*
 * Issue #761: the welcome video is on every player's Home until the signed-in person closes it, and an admin sets it with a normal YouTube or Vimeo link.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000";
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ", EMBED = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", OLD_EMBED = "https://media.example.test/welcome.mp4";

test("AC5 AC6 one parser: a YouTube or Vimeo video link becomes its embed address; every other link is not embeddable", () => {
  const embeds: [string, string][] = [
    [YOUTUBE, EMBED],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", EMBED],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=3", EMBED],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", EMBED],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?feature=share", EMBED],
    [EMBED, EMBED],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ?start=5", "https://www.youtube.com/embed/dQw4w9WgXcQ?start=5"],
    [" https://vimeo.com/123456 ", "https://player.vimeo.com/video/123456"],
    ["https://vimeo.com/123456?share=copy", "https://player.vimeo.com/video/123456"],
    // An unlisted Vimeo video plays only with its hash.
    ["https://vimeo.com/123456/0a1b2c3d4e?share=copy", "https://player.vimeo.com/video/123456?h=0a1b2c3d4e"],
    ["https://player.vimeo.com/video/123456?h=0a1b2c3d4e", "https://player.vimeo.com/video/123456?h=0a1b2c3d4e"],
  ];
  for (const [link, embed] of embeds) assert.equal(playerEmbedUrl(link), embed, link);
  for (const bad of ["https://drive.google.com/file/d/abc/view", "https://futxperform.com/video.mp4", "https://www.youtube.com/@futxperform", "https://www.youtube.com/playlist?list=PL1",
    "https://vimeo.com/showcase/123", "http://youtu.be/dQw4w9WgXcQ", "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "not a link", "", null])
    assert.equal(playerEmbedUrl(bad), null, String(bad));
  // Results videos (#362) still take any https link.
  assert.equal(videoEmbedUrl("https://cdn.example.test/clip.mp4"), "https://cdn.example.test/clip.mp4");
});

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  for (const [id, role] of [["player-alex", "player"], ["parent-pat", "parent"], ["lore", "admin"]]) {
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required,is_funds_reviewer) VALUES (?,?,?,1,?,'active',0,0,?)")
      .bind(id, id, `${id}@example.test`, role, role === "admin" ? 1 : 0).run();
  }
  const setLink = (url: string) => database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('welcome_video_url', ?, '2026-12-24', 'lore') ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(url).run();
  const close = (user: { id: string; actorId?: string; role: string; status: string } | null, origin = ORIGIN) =>
    closeWelcomeVideo(new Request(`${ORIGIN}/api/player/welcome-video/close`, { method: "POST", headers: { origin, host: "localhost:3000" } }), database, user);
  return { ...opened, setLink, close };
}
const ALEX = { id: "player-alex", role: "player", status: "active" };
/** Pat acting for Alex: the player the route serves is the child, the actor is the parent. */
const PAT_FOR_ALEX = { ...ALEX, actorId: "parent-pat" };

test("AC2 AC3 AC4 closing is saved for the person who is signed in: a parent and the child each close it for themselves; a new link does not open it again", async () => {
  const s = await seeded();
  try {
    assert.equal(await readWelcomeVideo(s.database, "player-alex"), null, "no link: nothing to show");
    await s.setLink(YOUTUBE);
    assert.deepEqual(await readWelcomeVideo(s.database, "player-alex"), { url: EMBED, closed: false });

    assert.equal((await s.close(PAT_FOR_ALEX)).status, 200);
    // The unpaid Home is read for the person signed in too, not for the child it shows.
    const unpaid = async (account: { id: string; name: string; actorId?: string }) => (await unpaidHome({ database: s.database, zone: "UTC" }, account, { positions: [], passports: [], passportRegion: "" })).welcomeVideo?.closed;
    assert.deepEqual([await unpaid({ id: "player-alex", name: "Alex", actorId: "parent-pat" }), await unpaid({ id: "player-alex", name: "Alex" })], [true, false]);
    assert.deepEqual([(await readWelcomeVideo(s.database, "parent-pat"))?.closed, (await readWelcomeVideo(s.database, "player-alex"))?.closed], [true, false]);
    const first = await s.database.prepare("SELECT closed_at AS at FROM welcome_video_closures WHERE account_id = 'parent-pat'").first<{ at: string }>();
    // Twice, and from two devices at once: still closed, the first time kept.
    assert.deepEqual((await Promise.all([s.close(PAT_FOR_ALEX), s.close(PAT_FOR_ALEX)])).map(response => response.status), [200, 200]);
    assert.deepEqual(await s.database.prepare("SELECT closed_at AS at FROM welcome_video_closures WHERE account_id = 'parent-pat'").first(), first);

    assert.equal((await s.close(ALEX)).status, 200);
    await s.setLink("https://vimeo.com/999");
    assert.deepEqual(await readWelcomeVideo(s.database, "player-alex"), { url: "https://player.vimeo.com/video/999", closed: true });
    await s.setLink("not a link");
    assert.equal(await readWelcomeVideo(s.database, "player-alex"), null, "a stored value that is no https link shows nothing");
  } finally { await s.proxy.dispose(); }
});

test("closing is refused from another site, signed out and for staff", async () => {
  const s = await seeded();
  try {
    assert.equal((await s.close(ALEX, "https://evil.test")).status, 403);
    assert.equal((await s.close(null)).status, 401);
    assert.equal((await s.close({ ...ALEX, status: "disabled" })).status, 401);
    assert.equal((await s.close({ id: "lore", role: "admin", status: "active" })).status, 401);
    assert.equal((await s.database.prepare("SELECT count(*) AS n FROM welcome_video_closures").first<{ n: number }>())!.n, 0);
  } finally { await s.proxy.dispose(); }
});

test("AC5 AC6 the setting keeps the admin's own link and refuses one that cannot be embedded, keeping the old link", async () => {
  const s = await seeded();
  try {
    const user = { id: "lore", role: "admin", status: "active", mustChangePassword: false };
    const flow = { database: s.database, appUrl: ORIGIN, now: () => Date.parse("2026-12-24T00:00:00Z") } as unknown as Parameters<typeof paymentSettingsRoute>[1];
    const put = async (welcomeVideoUrl: unknown, others: object = {}) => {
      const response = await paymentSettingsRoute(new Request(`${ORIGIN}/api/settings/payment`, { method: "PUT", headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ welcomeVideoUrl, ...others }) }), flow, user);
      return { status: response.status, body: await response.json() as { error?: string; settings?: PaymentSettings } };
    };
    const saved = await put(YOUTUBE);
    assert.deepEqual([saved.status, saved.body.settings?.welcomeVideoUrl], [200, YOUTUBE]);
    const refused = await put("https://drive.google.com/file/d/abc/view");
    assert.equal(refused.status, 400);
    assert.match(refused.body.error!, /YouTube or Vimeo/);
    assert.equal((await readPaymentSettings(s.database)).welcomeVideoUrl, YOUTUBE);
    assert.equal((await put(null)).body.settings?.welcomeVideoUrl, "", "clearing still works");

    // A link saved before #761 could be any https embed. It keeps playing, and the form, which sends it with every save, can still change something else.
    await s.setLink(OLD_EMBED);
    assert.equal(await readWelcomeVideoUrl(s.database), OLD_EMBED, "the welcome step after payment");
    assert.deepEqual(await readWelcomeVideo(s.database, "player-alex"), { url: OLD_EMBED, closed: false }, "Home");
    const { welcomeVideoUrl, ...others } = paymentSavePayload({ flow: true, banks: {}, video: OLD_EMBED, firstWeek: "", guide: "" });
    const other = await put(welcomeVideoUrl, others);
    assert.deepEqual([other.status, other.body.settings?.flow, other.body.settings?.welcomeVideoUrl], [200, true, OLD_EMBED]);
    assert.equal((await put("https://media.example.test/other.mp4")).status, 400, "a new link still has to be YouTube or Vimeo");
  } finally { await s.proxy.dispose(); }
});

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
const render = (node: React.ReactNode) => renderToStaticMarkup(h(AppRouterContext.Provider, { value: router }, node));

test("AC2 AC3 AC7 the card: nothing without a link; open, one player that does not autoplay and a Close button; closed, only the small link and no player loaded", () => {
  assert.equal(render(h(WelcomeVideoCard, { video: null })), "");
  const open = render(h(WelcomeVideoCard, { video: { url: EMBED, closed: false } }));
  assert.ok(open.includes(`src="${EMBED}"`) && open.includes('loading="lazy"') && />Close</.test(open));
  assert.ok(!/autoplay/.test(open) && !open.includes(WATCH_LABEL));
  const closed = render(h(WelcomeVideoCard, { video: { url: EMBED, closed: true } }));
  assert.ok(closed.includes(WATCH_LABEL) && !closed.includes("<iframe") && !closed.includes("ds-feature-video"));
});

test("AC5 the setting previews the typed link with the same parser, and shows an error for one that cannot be embedded", () => {
  const settings: PaymentSettings = { flow: true, banks: {}, rates: {}, welcomeVideoUrl: YOUTUBE, firstWeekVideoUrl: "", filmingGuideVideoUrl: "", tolerance: { short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500 }, autoConvert: false };
  const good = render(h(PaymentSettingsCard, { initial: settings }));
  assert.ok(good.includes(`src="${EMBED}"`) && !good.includes("cannot be played"));
  const old = render(h(PaymentSettingsCard, { initial: { ...settings, welcomeVideoUrl: OLD_EMBED } }));
  assert.ok(old.includes(`src="${OLD_EMBED}"`) && !old.includes("cannot be played"), "the link already saved is no error");
  const bad = render(h(PaymentSettingsCard, { initial: { ...settings, welcomeVideoUrl: "not a link" } }));
  assert.ok(!bad.includes("<iframe") && bad.includes("cannot be played"));
  assert.deepEqual([welcomeLinkUrl("https://drive.google.com/file/d/abc/view", YOUTUBE), welcomeLinkUrl("https://drive.google.com/file/d/abc/view", "")], [null, null], "a typed link that is not the saved one");
});
