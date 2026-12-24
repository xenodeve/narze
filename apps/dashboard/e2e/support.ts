import { expect, type Page, type Route } from "@playwright/test";

/** The one sign-in button of a signed-out page (#192). */
export const signInButton = (page: Page) => page.getByRole("main").getByRole("button", { name: "เข้าสู่ระบบด้วย Discord" });

/**
 * Signs in on the page as it is, through the real popup flow (Supabase Auth → fake Discord), as
 * whoever the fake Discord was last set to, and waits until the account control shows `name`.
 */
export async function signInHere(page: Page, name: string): Promise<void> {
  // Waited for from the start: on a busy machine it can close before the click returns.
  const closed = page.waitForEvent("popup").then((popup) => popup.waitForEvent("close"));
  await signInButton(page).click();
  await closed;
  await expect(page.getByTestId("account-name")).toHaveText(name);
}

/**
 * Signs in and opens the root page. Not signed in from there: that would open the server where the
 * user is in voice (#193), which only landing.spec.ts is about.
 */
export async function signInThroughPopup(page: Page, name: string): Promise<void> {
  await page.goto("/settings");
  await signInHere(page, name);
  await page.goto("/");
  await expect(page.getByTestId("account-name")).toHaveText(name);
}

/**
 * What says which server is the current one (#207): the marked row of a wide screen's left menu, a phone's
 * top bar, or the top row of the open player that covers it.
 */
export const currentGuild = (page: Page) =>
  page
    .getByRole("navigation", { name: "เซิร์ฟเวอร์ของคุณ" })
    .locator('[aria-current="true"]')
    .or(page.getByTestId("current-guild"))
    .last();

/** Signs out from Settings (#185), by clicks alone: the tab never reloads. */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole("link", { name: /^ตั้งค่าและบัญชี/ }).click();
  await page.getByRole("main").getByRole("button", { name: "ออกจากระบบ" }).click();
  // Done only now: a page opened earlier would still be signed in.
  await expect(signInButton(page)).toBeVisible();
}

/** A 1×1 PNG for Discord's CDN, so tests that show guild icons never reach the network. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** Answers Supabase Auth's authorize address, a sign-in's first stop, in place of Discord. */
export async function atDiscord(page: Page, answer: (route: Route) => Promise<void>): Promise<void> {
  // A popup closed while its request waits has nothing left to answer.
  await page.context().route("**/auth/v1/authorize**", (route) => answer(route).catch(() => {}));
}

/** The user has not answered yet. */
export const undecided = () => new Promise<void>(() => {});

/** The user pressed cancel in Discord. */
export const refused = (route: Route) =>
  route.fulfill({
    status: 302,
    headers: { location: "http://localhost:3100/auth/callback?error=access_denied" },
  });

/**
 * Shows the page as a build with the pictures, or without (#192): the build only says so on <html>
 * (lib/art.ts), so one build tests both, whatever this machine has. The pictures are 1×1 PNGs.
 */
export async function setArt(page: Page, present: boolean): Promise<void> {
  await page.route(
    (url) => url.port === "3100",
    async (route) => {
      if (route.request().resourceType() !== "document") return route.fallback();
      const response = await route.fetch();
      const plain = (await response.text()).replace(/(<html[^>]*?) data-art=""/, "$1");
      await route.fulfill({
        status: response.status(),
        contentType: "text/html; charset=utf-8",
        body: present ? plain.replace("<html", '<html data-art=""') : plain,
      });
    },
  );
  if (present) await page.route("**/art/*.jpg", (route) => route.fulfill({ contentType: "image/png", body: PNG }));
}

/** Serves every Discord CDN request with a tiny PNG; `missing` ids answer 404 instead. */
export async function stubDiscordCdn(page: Page, missing: string[] = []): Promise<void> {
  await page.route("https://cdn.discordapp.com/**", (route) =>
    missing.some((id) => route.request().url().includes(id))
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: "image/png", body: PNG }),
  );
}

/** The CDN URL the Backend builds for a guild icon (apps/backend/src/discord/discord-api.ts). */
export const guildIconUrl = (guildId: string, hash: string) =>
  `https://cdn.discordapp.com/icons/${guildId}/${hash}.png?size=96`;

/** What moves on the page now, as [animation or property, the element's test id or class]. */
export const moving = (page: Page): Promise<[what: string, where: string][]> =>
  page.evaluate(() =>
    document.getAnimations().flatMap((a): [string, string][] => {
      if (a.playState !== "running") return [];
      const el = (a.effect as KeyframeEffect | null)?.target;
      const what = a instanceof CSSAnimation ? a.animationName : a instanceof CSSTransition ? a.transitionProperty : "";
      return [[what || "script", el?.getAttribute("data-testid") ?? el?.getAttribute("class") ?? el?.localName ?? ""]];
    }),
  );

/** Everything that comes to rest has: what is measured before that is a place or a colour on its way. */
export const settled = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY)
        .map((a) => a.finished.catch(() => {})),
    ).then(() => {}),
  );
