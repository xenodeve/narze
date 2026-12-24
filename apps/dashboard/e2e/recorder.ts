import type { Page } from "@playwright/test";

/** For `page.addInitScript`: keeps every motion that starts, however short, for `started`. */
export const RECORD = `
window.__started = [];
{
  const nameOf = (el) => el.getAttribute?.("data-testid") ?? el.getAttribute?.("class") ?? el.localName;
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) { window.__started.push(["script", nameOf(this)]); return animate.apply(this, args); };
  addEventListener("transitionrun", (e) => window.__started.push([e.propertyName, nameOf(e.target)]), true);
  addEventListener("animationstart", (e) => window.__started.push([e.animationName, nameOf(e.target)]), true);
}`;

/** What has started since the last call, as [animation or property, the element's test id or class]. */
export const started = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __started: [string, string][] };
    return w.__started.splice(0).filter(([what]) => !["bar", "shimmer"].includes(what));
  });
