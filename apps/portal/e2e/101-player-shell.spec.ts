import { expect, test, type Locator, type Page } from "@playwright/test";
import { has, loopback, statePath } from "./support/accounts";

/*
 * Issue #171: the player's own mobile-first frame. Read only. Runs in both projects; the phone project is 375px wide (iPhone SE).
 * Run the local player auth setup with FUTXPERFORM_PLAYER_EMAIL and FUTXPERFORM_PLAYER_PASSWORD.
 * The seeded player needs a readable profile; for local development, point GHL_API_BASE at video:stub.
 */

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
}

async function expectFocusRing(control: Locator) {
  await expect(control).toBeFocused();
  await expect(control).toHaveCSS("outline-style", "solid");
  await expect(control).toHaveCSS("outline-width", "2px");
}

/** Issue #368: the one journey tracker, under the top bar on every player screen. */
const journey = (page: Page) => page.getByRole("navigation", { name: "Your journey" });

test.describe("player frame", () => {
  test.skip(!loopback() || !has("player"), "local only, with a seeded player sign-in");
  test.use({ storageState: statePath("player") });

  test("no breadcrumbs, search or sidebar; the name and one journey tracker; no sideways scroll; 44px targets and 16px text on a phone", async ({ page }, info) => {
    await page.goto("/player/home");
    await expect(page.locator(".ds-player-shell")).toBeVisible();
    await expect(page.locator("#app-sidebar, .app-breadcrumbs, .navbar__search")).toHaveCount(0);
    await expect(page.getByPlaceholder("Go to page")).toHaveCount(0);
    await expect(page.locator(".ds-player-shell__face .ds-trading-card__name")).not.toBeEmpty();
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await expect(journey(page)).toHaveCount(1);
    await expect(journey(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (info.project.name !== "mobile") return;
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ds-player-shell :is(button, a.fxp-button, .progress-step__button)")]
      .filter(node => node.offsetParent && !node.closest(".sr-only")).map(node => node.getBoundingClientRect()).filter(box => box.width > 0 && (box.height < 44 || box.width < 44)).length);
    expect(small).toBe(0);
    const tiny = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ds-player-shell__main :is(p, li, dd, dt, label)")]
      .filter(node => node.offsetParent && node.textContent?.trim()).filter(node => parseFloat(getComputedStyle(node).fontSize) < 16).length);
    expect(tiny).toBe(0);
  });

  test("Home: the tracker under the top bar, then the trading card's face (#384; no shield, journey card or next-step row), centred at desktop width", async ({ page }, info) => {
    await page.goto("/player/home?step=welcome");
    const hero = page.getByRole("region", { name: "Your profile" });
    const face = hero.locator("> .ds-trading-card");
    expect(await hero.evaluate(node => [...node.children].map(child => child.className))).toEqual(["ds-trading-card ds-player-shell__face"]);
    await expect(page.locator(".ds-next-card, .ds-player-card__steps, .ds-player-strip")).toHaveCount(0);
    await expect(page.locator("[class*=shield]")).toHaveCount(0);
    await expect(face.locator(".ds-club-card__tiles, .ds-club-tile, .ds-club-highlight, .ds-club-card__actions")).toHaveCount(0);
    // Order: top bar, tracker, card face, contacts, page.
    const contacts = page.locator(".ds-player-shell__contacts");
    const hasContacts = (await contacts.count()) > 0;
    expect(await page.locator(".ds-player-shell").evaluate(node => [...node.children].map(child => child.className.split(" ")[0]).filter(name => /__(top|tracker|hero|contacts|main)$/.test(name))))
      .toEqual(["ds-player-shell__top", "ds-player-shell__tracker", "ds-player-shell__hero", ...(hasContacts ? ["ds-player-shell__contacts"] : []), "ds-player-shell__main"]);
    const [topBox, trackerBox, faceBox] = [(await page.locator(".ds-player-shell__top").boundingBox())!, (await journey(page).boundingBox())!, (await face.boundingBox())!];
    const belowBox = (await (hasContacts ? contacts : page.locator(".ds-player-shell__main")).boundingBox())!;
    expect(topBox.y + topBox.height).toBeLessThanOrEqual(trackerBox.y + 1);
    expect(trackerBox.y + trackerBox.height).toBeLessThanOrEqual(faceBox.y + 1);
    expect(faceBox.y + faceBox.height).toBeLessThanOrEqual(belowBox.y + 1);
    const country = face.locator(".ds-trading-card__meta dd");
    if (await country.count()) await expect(country.first()).toHaveText(/\S/);
    const position = face.locator(".ds-trading-card__position");
    if (await position.count()) {
      await expect(position).not.toBeEmpty();
      await expect(position).toHaveAttribute("aria-label", /^Position: \S/);
    }
    if (info.project.name === "desktop") {
      const box = (await journey(page).boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(728);
      expect(Math.abs(box.x + box.width / 2 - await page.evaluate(() => document.documentElement.clientWidth / 2))).toBeLessThan(1);
    }
  });

  test("the tracker: six stops in one row with states in text, one current step, ticks before it, greyed steps after it that are not buttons, sub-steps only under the current step, nothing cut", async ({ page }) => {
    await page.goto("/player/home");
    const tracker = journey(page);
    const stops = tracker.locator(".ds-journey__step");
    await expect(stops).toHaveCount(6);
    const titles = await stops.evaluateAll(nodes => nodes.map(node => node.querySelector(".ds-journey__title")?.firstChild?.textContent ?? ""));
    expect(titles).toEqual(["Payment", "Welcome", "Your details", "CV and footage", "Highlight video", "Live"]);
    const tops = await stops.evaluateAll(nodes => nodes.map(node => Math.round(node.querySelector(".ds-journey__marker")!.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const stateText = /, (Done|Current step|Verifying|Not started)$/;
    for (const stop of await stops.all()) await expect(stop.locator(".ds-journey__title .sr-only")).toHaveText(stateText);
    const states = await stops.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-state")));
    const at = states.indexOf("current");
    expect(states.filter(state => state === "current").length).toBeLessThanOrEqual(1);
    if (at >= 0) {
      expect(states.slice(0, at).every(state => state === "done" || state === "verifying")).toBe(true);
      expect(states.slice(at + 1).every(state => state === "upcoming")).toBe(true);
      await expect(tracker.locator('[aria-current="step"]')).toHaveCount(1);
      await expect(tracker.locator(".ds-journey__heading")).toContainText(`Step ${at + 1} of 6`);
    } else await expect(tracker.locator(".ds-journey__now")).toHaveCount(0);
    await expect(tracker.locator('.ds-journey__step[data-state="upcoming"] button')).toHaveCount(0);
    const cut = await tracker.locator(".ds-journey__title, .ds-journey__sub-row").evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).length);
    expect(cut).toBe(0);
    await expectNoHorizontalOverflow(page);
  });

  test("the Me tab opens My profile with the trading card (or its face) above the facts line and side-by-side labels and values", async ({ page }, info) => {
    await page.goto("/player/home");
    const cardAvatar = page.locator(".ds-player-shell__hero > .ds-trading-card .ds-trading-card__art img");
    await expect(cardAvatar).toHaveAttribute("src", /^data:image\/svg\+xml/);
    const avatar = (await cardAvatar.getAttribute("src"))!;
    const homeNameSize = await page.locator(".ds-player-shell__hero > .ds-trading-card .ds-trading-card__name").evaluate(el => getComputedStyle(el).fontSize);
    await expect(journey(page)).toHaveCSS("border-radius", "20px");
    await expect(page.locator(".ds-player-tabs")).toHaveCSS("border-radius", "20px");
    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Me", exact: true }).click();
    await expect(page).toHaveURL(/\/player\/profile/);
    await expect(page.getByRole("heading", { name: "Player Information" })).toBeVisible();
    // Issue #384: the full club card leads Me (Membership in its header, no Membership row, Settings stays); when it cannot be built, the card's face with the same avatar.
    const identity = page.locator(".player-detail__identity");
    const full = page.locator(".player-me > .ds-club-card");
    const own = (await full.count()) ? full : identity.locator("> .ds-club-card--face");
    await expect(own.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[class*=shield]")).toHaveCount(0);
    // One name size on Home and My profile (the shell's h1 rule does not override it).
    await expect(own.locator(".ds-trading-card__name")).toHaveCSS("font-size", homeNameSize);
    if (await full.count()) {
      await expect(full.locator(".ds-club-card__head").getByRole("link", { name: "Membership" })).toHaveAttribute("href", "/player/membership");
      await expect(page.locator(".player-me > .fxp-item").filter({ hasText: "Membership" })).toHaveCount(0);
      await expect(page.locator(".player-me > .fxp-item").filter({ hasText: "Settings" })).toHaveCount(1);
      const tiles = full.locator(".ds-club-tile");
      await expect(tiles).toHaveCount(3);
      await expect(full.locator(".ds-club-tile[data-highlight]")).toHaveCount(1);
      if (info.project.name === "mobile") {
        const tops = await tiles.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
        expect(new Set(tops).size, "the three tiles in one row at 375px").toBe(1);
      }
    } else {
      await expect(own.locator(".ds-trading-card__art img")).toHaveAttribute("src", avatar);
      await expect(own.locator(".ds-club-tile, .ds-club-card__actions")).toHaveCount(0);
    }
    await expect(identity.locator(".player-detail__facts")).toBeVisible();
    await expect(page.locator(".player-detail__body").first()).toHaveCSS("border-radius", "20px");
    const rows = page.locator(".player-info > div").filter({ has: page.locator("dt") });
    expect(await rows.count()).toBeGreaterThan(1);
    for (const row of await rows.all()) {
      const [label, value] = await Promise.all([row.locator("dt").boundingBox(), row.locator("dd").boundingBox()]);
      expect(label!.x + label!.width).toBeLessThanOrEqual(value!.x);
    }
    await expectNoHorizontalOverflow(page);
  });

  test("the tracker's current step opens its step and focuses its heading", async ({ page }) => {
    await page.goto("/player/home");
    const current = journey(page).locator('button.ds-journey__stop[aria-current="step"]');
    if (!await current.count()) return; // Live (nothing current), or the current step has no screen (Live).
    await current.click();
    await expect(page).toHaveURL(/[?&]step=/);
    await expect(page.locator(".ds-wizard-panel__title")).toBeFocused();
  });

  test("the page tabs show keyboard focus; Settings holds Sign out", async ({ page }) => {
    await page.goto("/player/home");
    const tabs = page.getByRole("navigation", { name: "Pages" });
    await tabs.getByRole("link", { name: "Home" }).focus();
    await page.keyboard.press("Tab");
    const profileTab = tabs.getByRole("link", { name: "Me", exact: true });
    await expectFocusRing(profileTab);
    await page.keyboard.press("Enter");
    await expect(profileTab).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Tab");
    await expectFocusRing(tabs.getByRole("link", { name: "Settings" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("top bar: the logo in the true centre, the bell on the right, no account button; the card face shows the position tag with its full name when there is one", async ({ page }) => {
    await page.goto("/player/home");
    await expect(page.getByRole("button", { name: "Your account" })).toHaveCount(0);
    const [bar, logo] = await Promise.all([page.locator(".ds-player-shell__top").boundingBox(), page.getByRole("link", { name: "FUTXPERFORM, Home" }).boundingBox()]);
    expect(Math.abs(logo!.x + logo!.width / 2 - (bar!.x + bar!.width / 2))).toBeLessThanOrEqual(1);
    const position = page.locator(".ds-player-shell__face .ds-trading-card__position");
    if (await position.count()) {
      await expect(position).toHaveAttribute("aria-label", /^Position: \S/);
      await expect(position).toHaveAttribute("role", "img");
      await expect(position).toHaveAttribute("title", /\S/);
    }
    const tabs = page.getByRole("navigation", { name: "Pages" });
    const [island, viewport] = [(await tabs.boundingBox())!, page.viewportSize()!];
    expect(island.x).toBeGreaterThan(0);
    expect(island.x + island.width).toBeLessThan(viewport.width);
    expect(island.y + island.height).toBeLessThan(viewport.height);
    expect(Math.abs(island.x + island.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
    const [islandRadius, cardRadius] = await Promise.all([tabs.evaluate(node => getComputedStyle(node).borderTopLeftRadius), journey(page).evaluate(node => getComputedStyle(node).borderTopLeftRadius)]);
    expect(islandRadius).toBe(cardRadius);
    await expectNoHorizontalOverflow(page);
  });

  test("long names ellipsize; long tracker titles wrap inside their column", async ({ page }) => {
    await page.goto("/player/home?step=welcome");
    const label = "Alexandria Montgomery Long Name and Extended Step Title ".repeat(8).trim();
    const field = page.locator(".ds-player-shell__face .ds-trading-card__name");
    await field.evaluate((node, value) => { node.textContent = value; }, label);
    await expect(field).toHaveCSS("text-overflow", "ellipsis");
    expect(await field.evaluate(node => node.scrollWidth)).toBeGreaterThan(await field.evaluate(node => node.clientWidth));
    await journey(page).locator(".ds-journey__title").first().evaluate(node => { node.firstChild!.textContent = "Highlightvideohighlightvideo"; });
    await expectNoHorizontalOverflow(page);
  });

  test("Home's Payment step (the receipt) shows no hero; the one tracker stays", async ({ page }) => {
    await page.goto("/player/home?step=onboarding");
    await expect(page.locator(".ds-player-shell__main")).toBeVisible();
    await expect(page.getByRole("region", { name: "Your profile" })).toHaveCount(0);
    await expect(journey(page)).toHaveCount(1);
    await expect(page.locator(".ds-player-shell .ds-trading-card")).toHaveCount(0);
    await page.goto("/player/home");
    await expect(page.getByRole("region", { name: "Your profile" })).toBeVisible();
  });

  test("at the end of the scroll the page clears the island (--island-space)", async ({ page }) => {
    await page.goto("/player/home");
    const tabs = page.getByRole("navigation", { name: "Pages" });
    await expect(tabs).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => {
      const [bar, last] = await Promise.all([tabs.boundingBox(), page.locator(".ds-player-shell__main > :last-child").boundingBox()]);
      return last!.y + last!.height - bar!.y;
    }).toBeLessThanOrEqual(0);
  });

  test("the desktop floating tabs leave the final action reachable", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only");
    await page.goto("/player/home?step=onboarding");
    const tabs = page.getByRole("navigation", { name: "Pages" });
    const action = page.locator(".ds-wizard-panel__action").getByRole("button", { name: "Continue" });
    await expect(action).toBeVisible();
    await expect(tabs).toHaveCSS("position", "fixed");
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(800);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => {
      const [button, bar] = await Promise.all([action.boundingBox(), tabs.boundingBox()]);
      return button!.y + button!.height - bar!.y;
    }).toBeLessThanOrEqual(0);
    await expect(action).toBeInViewport({ ratio: 1 });
    await expectNoHorizontalOverflow(page);
  });

  test("the Next.js dev overlay reports no issues on Home or My profile", async ({ page }) => {
    for (const path of ["/player/home", "/player/profile"]) {
      await page.goto(path);
      await expect(page.locator(".ds-player-shell")).toBeVisible();
      const issues = page.locator("nextjs-portal [data-issues-count]");
      // Production builds omit the overlay.
      if (await issues.count()) await expect(issues, path).toHaveText("0");
    }
  });

  test("a step screen tightens the identity on a phone and keeps the tracker; Home is not compact", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone only");
    await page.goto("/player/home?step=welcome");
    await expect(page.locator(".ds-player-shell")).toHaveClass(/ds-player-shell--compact/);
    await expect(journey(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.goto("/player/home");
    await expect(page.locator(".ds-player-shell")).not.toHaveClass(/ds-player-shell--compact/);
  });

  test("no CV, video, footage or payment stepper of its own on the steps: one tracker", async ({ page }) => {
    for (const step of ["onboarding", "cv", "video"]) {
      await page.goto(`/player/home?step=${step}`);
      await expect(page.locator(".ds-player-shell__main")).toBeVisible();
      await expect(page.getByRole("region", { name: /^(CV progress|Video progress|Payment steps)$/ })).toHaveCount(0);
      await expect(page.getByRole("list", { name: "Footage steps" })).toHaveCount(0);
      await expect(page.locator(".ds-journey")).toHaveCount(1);
    }
  });

  test("no gradients in the player frame outside the glass card (its sheen and the ambient backdrop)", async ({ page }) => {
    for (const path of ["/player/home", "/player/home?step=onboarding", "/player/profile"]) {
      await page.goto(path);
      await expect(page.locator(".ds-player-shell")).toBeVisible();
      const graded = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ds-player-shell, .ds-player-shell *")]
        .filter(node => !node.classList.contains("ds-player-card") && /gradient/.test(getComputedStyle(node).backgroundImage + getComputedStyle(node).maskImage)).map(node => node.className));
      expect(graded, path).toEqual([]);
    }
  });

  test("the tracker fits a 375px phone without sideways scroll", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone only");
    await page.setViewportSize({ width: 375, height: 568 });
    await page.goto("/player/home");
    const tracker = journey(page);
    await expect(tracker).toBeVisible();
    const box = (await tracker.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(await tracker.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expectNoHorizontalOverflow(page);
  });

  for (const bottomInset of [0, 34]) {
    test.describe(`short phone with a ${bottomInset}px bottom inset`, () => {
      test.beforeEach(async ({ page }, info) => {
        test.skip(info.project.name !== "mobile", "phone only");
        await page.setViewportSize({ width: 375, height: 568 });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: bottomInset } });
        await page.goto("/player/home?step=onboarding");
      });

      test("Continue is reachable above the tabs at first paint", async ({ page }) => {
        const action = page.locator(".ds-wizard-panel__action");
        const button = action.getByRole("button", { name: "Continue" });
        const tabBar = page.getByRole("navigation", { name: "Pages" });
        await expect(button).toBeVisible();
        await expect(action).toHaveCSS("position", "sticky");
        const [control, tabs] = await Promise.all([button.boundingBox(), tabBar.boundingBox()]);
        // The island floats 12px (--space-3) above the safe area.
        expect(tabs!.y + tabs!.height).toBeCloseTo(568 - 12 - bottomInset, 0);
        expect(control!.y + control!.height).toBeLessThanOrEqual(tabs!.y);
      });

      test("Continue is reachable and clears the final content after scrolling", async ({ page }) => {
        const action = page.locator(".ds-wizard-panel__action");
        const button = action.getByRole("button", { name: "Continue" });
        const tabBar = page.getByRole("navigation", { name: "Pages" });
        const lastContent = page.locator(".onboarding-step__main");
        await expect(lastContent).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(button).toBeInViewport({ ratio: 1 });
        const [content, actionBox, control, tabs] = await Promise.all([
          lastContent.boundingBox(), action.boundingBox(), button.boundingBox(), tabBar.boundingBox(),
        ]);
        expect(content!.y + content!.height).toBeLessThanOrEqual(actionBox!.y + 1);
        expect(control!.y + control!.height).toBeLessThanOrEqual(tabs!.y);
        await expectNoHorizontalOverflow(page);
      });
    });
  }
});
