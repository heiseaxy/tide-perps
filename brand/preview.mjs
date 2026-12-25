// Makes client/public/preview.jpg, the picture shown when someone shares the site's link.
//   node brand/preview.mjs
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const file = (path) => readFileSync(new URL(path, import.meta.url));
const data = (type, path) =>
  `data:${type};base64,${file(path).toString("base64")}`;
const font = import.meta
  .resolve("@fontsource-variable/league-gothic/files/league-gothic-latin-wdth-normal.woff2");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
@font-face { font-family: League; src: url(${data("font/woff2", font)}); }
body { margin: 0; height: 630px; color: #f3edd8; font-family: League; text-transform: uppercase;
  background: linear-gradient(90deg, #070707b0, #07070000 75%), url(${data("image/webp", "../client/src/art/desert.webp")}) center / cover; }
div { position: absolute; left: 64px; top: 48px; display: flex; align-items: center; gap: 18px; font-size: 72px; }
img { width: 84px; }
h1 { position: absolute; left: 64px; bottom: 48px; margin: 0; font-size: 210px; font-weight: 400; line-height: .9; }
</style><div><img src="${data("image/svg+xml", "../client/public/tide.svg")}">Tide</div><h1>Trade<br>the tide</h1>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({
  path: new URL("../client/public/preview.jpg", import.meta.url).pathname,
  type: "jpeg",
  quality: 88,
});
await browser.close();
