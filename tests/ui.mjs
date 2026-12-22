// Run against the built React bundle and the local development API, not a browser.
import { JSDOM } from "jsdom";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const root = "http://127.0.0.1:5173/";
const dom = new JSDOM('<div id="root"></div>', {
  url: root,
  pretendToBeVisual: true,
});
const { window: w } = dom;
for (const key of [
  "window",
  "document",
  "location",
  "localStorage",
  "HTMLElement",
  "MutationObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "history",
  "Element",
  "Node",
  "Event",
])
  globalThis[key] = w[key];
w.scrollTo = () => {};
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
const run = globalThis.fetch;
globalThis.fetch = (url, options) => run(new URL(url, root), options);
const buttons = () => [...document.querySelectorAll("button,a")];
const byText = (text) =>
  buttons().find((b) =>
    b.textContent.toLowerCase().startsWith(text.toLowerCase()),
  );
async function until(f) {
  for (let i = 0; i < 150; i++) {
    if (f()) return;
    await delay(20);
  }
  throw Error(
    "Timed out: " + f + "\n" + document.body.textContent.slice(0, 1300),
  );
}
async function click(b) {
  assert.ok(b);
  b.click();
  await delay(40);
}
test("React desk through Vite proxy: open, move, confirm, history, navigation and saved feed", async () => {
  const html = readFileSync("client/dist/index.html", "utf8");
  const file = html.match(/src="\.\/(assets\/index-[^"]+\.js)"/)[1];
  await import("../client/dist/" + file);
  await until(() => byText("Open long"));
  assert.match(document.body.textContent, /\$123.50M/);
  await click(byText("Open long"));
  await until(() => document.querySelectorAll("tbody tr").length === 3);
  await click(document.querySelector('[aria-label="Raise TVL"]'));
  await until(() =>
    document.querySelector("tbody tr").textContent.includes("+$5.00"),
  );
  await click(byText("Close"));
  await click(byText("Confirm close"));
  await until(() =>
    document.querySelector("tbody tr").textContent.includes("Closed"),
  );
  assert.ok(document.querySelector("tbody tr").textContent.includes("+$5.00"));
  await click(byText("Simulated feed"));
  await click(byText("Simulate from saved"));
  await until(() => document.body.textContent.includes("Saved starting TVL"));
  await click(byText("Markets"));
  await until(() => document.querySelector(".marketList"));
  await click(document.querySelectorAll(".marketList button")[3]);
  await until(() => byText("Open long · uniswap"));
  await click(byText("Short"));
  await click(byText("Open short"));
  await until(() =>
    document.querySelector("tbody tr").textContent.includes("Uniswap"),
  );
  await click(byText("Portfolio"));
  await until(() => document.querySelector(".portfolio"));
  assert.equal(document.querySelector("[role=alert]"), null);
  console.log("Portfolio", document.querySelector(".portfolio").textContent);
});
// Query cache cleanup timers otherwise keep Node alive after the DOM is gone.
process.on("beforeExit", () => w.close());
