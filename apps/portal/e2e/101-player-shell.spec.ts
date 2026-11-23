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

/** A step's visible title, without its screen-reader state ("CV upload", not "CV upload, Current step"). */
const stepTitle = (step: Locator) => step.locator(".progress-step__title").evaluate(node => node.firstChild?.textContent ?? "");

async function expectFocusRing(control: Locator) {
  await expect(control).toBeFocused();
  await expect(control).toHaveCSS("outline-style", "solid");
  await expect(control).toHaveCSS("outline-width", "2px");
}

/** The journey disclosure in the profile card: closed on a phone, open on a desktop (issue #171). */
const journey = (page: Page) => page.locator(".ds-player-card").getByRole("region", { name: "Your journey" });
async function openJourney(page: Page) {
  const toggle = journey(page).locator(".ds-progress-disclosure__toggle");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return page.getByRole("navigation", { name: "Setup steps" });
}

test.describe("player frame", () => {
  test.skip(!loopback() || !has("player"), "local only, with a seeded player sign-in");
  test.use({ storageState: statePath("player") });

  test("no breadcrumbs, search or sidebar; the name and the steps strip in the profile card; no sideways scroll; 44px targets and 16px text on a phone", async ({ page }, info) => {
    await page.goto("/player/home");
    await expect(page.locator(".ds-player-shell")).toBeVisible();
    await expect(page.locator("#app-sidebar, .app-breadcrumbs, .navbar__search")).toHaveCount(0);
    await expect(page.getByPlaceholder("Go to page")).toHaveCount(0);
    await expect(page.locator(".ds-shield-card__name")).not.toBeEmpty();
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await expect(journey(page).locator(".ds-progress-disclosure__toggle")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (info.project.name !== "mobile") return;
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ds-player-shell :is(button, a.fxp-button, .progress-step__button)")]
      .filter(node => node.offsetParent && !node.closest(".sr-only")).map(node => node.getBoundingClientRect()).filter(box => box.width > 0 && (box.height < 44 || box.width < 44)).length);
    expect(small).toBe(0);
    const tiny = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ds-player-shell__main :is(p, li, dd, dt, label)")]
      .filter(node => node.offsetParent && node.textContent?.trim()).filter(node => parseFloat(getComputedStyle(node).fontSize) < 16).length);
    expect(tiny).toBe(0);
  });

  test("Home hero: standalone centred shield above the glass card with journey and next-step sections, centred at desktop width", async ({ page }, info) => {
    await page.goto("/player/home");
    const hero = page.getByRole("region", { name: "Your profile" });
    const shield = hero.locator("> .ds-shield-card");
    const card = hero.locator("> .ds-player-card");
    expect(await hero.evaluate(node => [...node.children].map(child => child.className))).toEqual(["ds-shield-card ds-player-shell__shield", "ds-player-card ds-glass"]);
    const order = await card.evaluate(node => [...node.children].map(child => child.className));
    expect(order).toEqual(["ds-player-card__section ds-player-card__steps", "ds-player-card__section ds-player-card__next"]);
    await expect(shield).toHaveAttribute("data-accent", "gold");
    const [cardBox, shieldBox] = [(await card.boundingBox())!, (await shield.boundingBox())!];
    expect(shieldBox.y + shieldBox.height).toBeLessThanOrEqual(cardBox.y + 1);
    expect(Math.abs(shieldBox.x + shieldBox.width / 2 - (cardBox.x + cardBox.width / 2))).toBeLessThanOrEqual(2);
    const flag = shield.locator(".ds-shield-card__flag");
    if (await flag.count()) await expect(flag).toHaveAttribute("aria-label", /\S/);
    const position = shield.locator(".ds-shield-card__position");
    if (await position.count()) {
      await expect(position.locator(".ds-shield-card__pos-code")).not.toBeEmpty();
      await expect(position.locator(".ds-position-pitch")).toHaveAttribute("aria-hidden", "true");
    }
    const current = (await openJourney(page)).locator(".progress-step--current").first();
    if (await current.count()) {
      await expect(card.locator(".ds-next-card__title")).toHaveText(await stepTitle(current));
    }
    if (info.project.name === "desktop") {
      const heroBox = (await hero.boundingBox())!;
      expect(heroBox.width).toBeLessThanOrEqual(728);
      expect(Math.abs(heroBox.x + heroBox.width / 2 - await page.evaluate(() => document.documentElement.clientWidth / 2))).toBeLessThan(1);
    }
  });

  test("the journey: a disclosure row (closed on a phone, open on a desktop, no number prefix); open, a vertical list with states in text, reachable steps are buttons, locked steps are not, no title cut", async ({ page }, info) => {
    await page.goto("/player/home");
    const toggle = journey(page).locator(".ds-progress-disclosure__toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", info.project.name === "mobile" ? "false" : "true");
    if (info.project.name === "mobile") await expect(toggle.locator(".ds-progress-disclosure__summary")).toHaveText(/^[^·\d][^·]* · \d of 5, /);
    else await expect(toggle.locator(".ds-progress-disclosure__label")).toHaveText("Your journey");
    const strip = await openJourney(page);
    await expect(strip.getByRole("list")).toBeVisible();
    // The same ProgressSteps list as the CV and video sub-steps, vertical; reachable stops are buttons, locked ones are text.
    await expect(strip.locator(".progress-steps--vertical")).toBeVisible();
    const steps = strip.locator(".progress-step");
    await expect(steps).toHaveCount(5);
    const stateText = /, (Complete|Current step|Not started|Locked)$/;
    for (const step of await steps.all()) {
      await expect(step.locator(".progress-step__title .sr-only")).toHaveText(stateText);
      const locked = await step.evaluate(node => node.classList.contains("progress-step--locked"));
      await expect(step.locator(".progress-step__button")).toHaveCount(locked ? 0 : 1);
    }
    const tops = await steps.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(5);
    const cut = await strip.locator(".progress-step__title").evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).length);
    expect(cut).toBe(0);
    const last = strip.getByRole("button").last();
    const title = await stepTitle(last);
    await last.click();
    await expect(last).toHaveAttribute("aria-current", "step");
    if (info.project.name === "mobile") {
      // Picking a step on a phone folds the row again; it previews the picked step.
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle.locator(".ds-progress-disclosure__title")).toHaveText(title);
    } else {
      await expect(last.locator(".progress-step__title")).toHaveCSS("font-weight", "700");
    }
    await expectNoHorizontalOverflow(page);
  });

  test("the Me tab opens My profile with the standalone shield above the facts line and side-by-side labels and values", async ({ page }) => {
    await page.goto("/player/home");
    const cardAvatar = page.locator(".ds-player-shell__hero > .ds-shield-card .ds-shield-card__portrait img");
    await expect(cardAvatar).toHaveAttribute("src", /^data:image\/svg\+xml/);
    const avatar = (await cardAvatar.getAttribute("src"))!;
    const homeNameSize = await page.locator(".ds-player-shell__hero > .ds-shield-card .ds-shield-card__name").evaluate(el => getComputedStyle(el).fontSize);
    await expect(page.locator(".ds-player-shell__hero > .ds-player-card")).toHaveCSS("border-radius", "20px");
    // Liquid glass (owner, 23 Nov): a frosted, translucent journey/next-step card below the standalone shield.
    await expect(page.locator(".ds-player-shell__hero > .ds-player-card")).toHaveCSS("backdrop-filter", /blur\(20px\)/);
    await expect(page.locator(".ds-player-tabs")).toHaveCSS("border-radius", "20px");
    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Me", exact: true }).click();
    await expect(page).toHaveURL(/\/player\/profile/);
    await expect(page.getByRole("heading", { name: "Player Information" })).toBeVisible();
    // Standalone PlayerShieldCard above the facts block: the avatar, the name as the h1, the same flag and position.
    const identity = page.locator(".player-detail__identity");
    const own = identity.locator("> .ds-shield-card");
    await expect(own.locator(".ds-shield-card__portrait img")).toHaveAttribute("src", avatar);
    await expect(own.getByRole("heading", { level: 1 })).toBeVisible();
    // One shield name size on Home and My profile (the shell's h1 rule does not override it).
    await expect(own.locator(".ds-shield-card__name")).toHaveCSS("font-size", homeNameSize);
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

  test("the next-step card selects the current step and focuses its heading", async ({ page }, info) => {
    await page.goto("/player/home");
    const strip = await openJourney(page);
    const title = await stepTitle(strip.locator(".progress-step--current .progress-step__button").first());
    const current = strip.getByRole("button", { name: title, exact: false }).first();
    // On a phone a step screen folds the header and hides the card, so the card is used from Home there.
    if (info.project.name !== "mobile") {
      const other = strip.getByRole("button").filter({ hasNotText: title }).first();
      await other.click();
      await expect(other).toHaveAttribute("aria-current", "step");
    }
    await page.getByRole("button", { name: `Next step ${title}` }).click();
    await expect(current).toHaveAttribute("aria-current", "step");
    const heading = page.locator(".ds-wizard-panel__title");
    await expect(heading).toHaveText(title);
    await expect(heading).toBeFocused();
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

  test("top bar: the logo in the true centre, the bell on the right, no account button; the identity shows the position with its mini pitch when there is one", async ({ page }) => {
    await page.goto("/player/home");
    await expect(page.getByRole("button", { name: "Your account" })).toHaveCount(0);
    const [bar, logo] = await Promise.all([page.locator(".ds-player-shell__top").boundingBox(), page.getByRole("link", { name: "FUTXPERFORM, Home" }).boundingBox()]);
    expect(Math.abs(logo!.x + logo!.width / 2 - (bar!.x + bar!.width / 2))).toBeLessThanOrEqual(1);
    const position = page.locator(".ds-shield-card__position");
    if (await position.count()) {
      await expect(position.locator(".sr-only")).toHaveText(/^Position: \S/);
      await expect(position).toHaveAttribute("title", /\S/);
      const pitch = position.locator(".ds-position-pitch");
      if (await pitch.count()) await expect(pitch).toHaveAttribute("aria-hidden", "true");
    }
    const tabs = page.getByRole("navigation", { name: "Pages" });
    const [island, viewport] = [(await tabs.boundingBox())!, page.viewportSize()!];
    expect(island.x).toBeGreaterThan(0);
    expect(island.x + island.width).toBeLessThan(viewport.width);
    expect(island.y + island.height).toBeLessThan(viewport.height);
    expect(Math.abs(island.x + island.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
    const [islandRadius, cardRadius] = await Promise.all([tabs.evaluate(node => getComputedStyle(node).borderTopLeftRadius), page.locator(".ds-player-card").first().evaluate(node => getComputedStyle(node).borderTopLeftRadius)]);
    expect(islandRadius).toBe(cardRadius);
    await expectNoHorizontalOverflow(page);
  });

  test("long names, card titles and the closed journey row ellipsize", async ({ page }) => {
    await page.goto("/player/home");
    const strip = journey(page);
    const toggle = strip.locator(".ds-progress-disclosure__toggle");
    if (await toggle.getAttribute("aria-expanded") === "true") await toggle.click();
    const tile = toggle.locator(".ds-progress-disclosure__summary");
    const label = "Alexandria Montgomery Long Name and Extended Step Title ".repeat(8).trim();
    for (const field of [page.locator(".ds-shield-card__name"), page.locator(".ds-next-card__title")]) {
      await field.evaluate((node, value) => { node.textContent = value; }, label);
      await expect(field).toHaveCSS("text-overflow", "ellipsis");
      expect(await field.evaluate(node => node.scrollWidth)).toBeGreaterThan(await field.evaluate(node => node.clientWidth));
    }
    await tile.locator(".ds-progress-disclosure__title").evaluate((node, value) => { node.textContent = value; }, label);
    await expect(tile).toHaveCSS("text-overflow", "ellipsis");
    expect(await tile.evaluate(node => node.scrollWidth)).toBeGreaterThan(await tile.evaluate(node => node.clientWidth));
    expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(117);
    await expectNoHorizontalOverflow(page);
  });

  test("Home's Payment step (the receipt) shows no hero: the step has its own stepper", async ({ page }) => {
    await page.goto("/player/home?step=onboarding");
    await expect(page.locator(".ds-player-shell__main")).toBeVisible();
    await expect(page.getByRole("region", { name: "Your profile" })).toHaveCount(0);
    await expect(page.locator(".ds-player-shell .ds-shield-card")).toHaveCount(0);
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

  test("a step screen tightens the profile card on a phone and keeps the stepper; Home keeps the next-step row; Next step goes compact without a reload", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone only");
    await page.goto("/player/home?step=cv");
    await expect(page.locator(".ds-player-shell")).toHaveClass(/ds-player-shell--compact/);
    await expect(page.locator(".ds-next-card")).toBeHidden();
    // The journey stays as the closed row, the navigation between steps.
    await expect(journey(page).locator(".ds-progress-disclosure__toggle")).toHaveAttribute("aria-expanded", "false");
    await expectNoHorizontalOverflow(page);
    await page.goto("/player/home");
    await expect(page.locator(".ds-player-shell")).not.toHaveClass(/ds-player-shell--compact/);
    const next = page.locator("button.ds-next-card");
    await expect(page.locator(".ds-next-card")).toBeVisible();
    if (!await next.count()) return; // All steps done.
    await next.click();
    await expect(page.locator(".ds-player-shell")).toHaveClass(/ds-player-shell--compact/);
    await page.getByRole("link", { name: "Home" }).last().click();
    await expect(page.locator(".ds-player-shell")).not.toHaveClass(/ds-player-shell--compact/);
  });

  test("the CV and video sub-steps fold into one row: closed on a phone, open on a desktop; the row toggles by click and keyboard", async ({ page }, info) => {
    for (const [step, label] of [["cv", "CV progress"], ["video", "Video progress"]] as const) {
      await page.goto(`/player/home?step=${step}`);
      const card = page.getByRole("region", { name: label });
      if (!await card.count()) continue; // The step is locked for this player.
      const toggle = card.locator(".ds-progress-disclosure__toggle");
      const panel = page.locator(`#${await toggle.getAttribute("aria-controls")}`);
      await expect(toggle.locator(".ds-progress-disclosure__summary")).toHaveText(/^[^·]+ · \d of \d, /);
      const mobile = info.project.name === "mobile";
      await expect(toggle).toHaveAttribute("aria-expanded", mobile ? "false" : "true");
      await expect(panel).toBeVisible({ visible: !mobile });
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", mobile ? "true" : "false");
      await expect(panel).toBeVisible({ visible: mobile });
      await expect(card.getByRole("status")).toHaveText(mobile ? `${label} shown` : `${label} hidden`);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expectFocusRing(toggle);
      await page.keyboard.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", mobile ? "false" : "true");
      const box = (await card.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      // The row is the flush head of the step card (issue #171): no card of its own above it.
      const main = page.locator(`.${step === "cv" ? "cv-card__main" : "video-step__main"}`);
      await expect(main.locator(":scope > .ds-progress-disclosure--head")).toHaveCount(1);
      // A straight, edge-to-edge hairline under the head (owner, 23 Nov), as the player card's inner dividers; the open list is vertical.
      const head = main.locator(":scope > .ds-progress-disclosure--head");
      await expect(head).toHaveCSS("border-radius", "0px");
      await expect(head).toHaveCSS("border-bottom-style", "solid");
      const [headBox, mainBox] = [(await head.boundingBox())!, (await main.boundingBox())!];
      expect(Math.abs(headBox.x - mainBox.x)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(headBox.width - mainBox.width)).toBeLessThanOrEqual(3);
      if (await panel.isVisible()) await expect(panel.locator(".progress-steps--vertical")).toBeVisible();
      await expect(main).toHaveCSS("border-radius", "20px");
      await expect(card).toHaveCSS("box-shadow", "none");
      await expectNoHorizontalOverflow(page);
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

  test("the stepper in the profile card stays under 117px on a short phone", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phone only");
    await page.setViewportSize({ width: 375, height: 568 });
    await page.goto("/player/home?step=cv");
    const strip = journey(page);
    await expect(strip).toBeVisible();
    expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(117);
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
