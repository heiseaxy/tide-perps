// Records the whole Tide journey in the real app, on Testnet, with a throwaway wallet.
// Needs `npm run dev`.  node content/video/explainer_record.mjs OUTDIR
// Writes jpg frames plus log.json: frame times, step marks and the waits to cut out.
import { chromium } from "playwright-core";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { mkdirSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
mkdirSync(dir, { recursive: true });
const key = Keypair.random(),
  network = { network: "TESTNET", networkPassphrase: Networks.TESTNET };
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 810 },
  deviceScaleFactor: 4 / 3,
});
const p = await context.newPage();
p.setDefaultTimeout(45000);
await p.exposeFunction("standInWallet", (m) => {
  if (m.type === "REQUEST_CONNECTION_STATUS") return { isConnected: true };
  if (m.type === "REQUEST_ALLOWED_STATUS") return { isAllowed: true };
  if (/REQUEST_(ACCESS|PUBLIC_KEY)/.test(m.type)) return { publicKey: key.publicKey() };
  if (/NETWORK/.test(m.type)) return { networkDetails: network };
  if (m.type !== "SUBMIT_TRANSACTION") return {};
  const tx = TransactionBuilder.fromXDR(m.transactionXdr, Networks.TESTNET);
  tx.sign(key);
  return { signedTransaction: tx.toXDR(), signerAddress: key.publicKey() };
});
await p.addInitScript(() => {
  addEventListener("message", async (e) => {
    if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
    const { messageId, ...m } = e.data,
      answer = await window.standInWallet(m);
    postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: messageId, ...answer }, location.origin);
  });
  // A visible pointer. Popover keeps it above dialogs.
  addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.popover = "manual";
    c.innerHTML =
      '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1 4 7-3 1.500-4-7-5 5z" fill="#f3edd8" stroke="#070707" stroke-width="1.500"/></svg><i></i>';
    c.style.cssText =
      "position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none;z-index:99999";
    c.querySelector("i").style.cssText =
      "position:absolute;left:-18px;top:-18px;width:44px;height:44px;border-radius:50%;border:3px solid #fd8a46;opacity:0";
    document.body.append(c);
    c.showPopover();
    const place = (e) => (c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`);
    addEventListener("mousemove", place, true);
    addEventListener(
      "mousedown",
      () =>
        c.querySelector("i").animate(
          [{ opacity: 1, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.3)" }],
          { duration: 450 },
        ),
      true,
    );
    new MutationObserver(() => {
      if (document.querySelector("dialog[open]")) (c.hidePopover(), c.showPopover());
    }).observe(document.body, { childList: true, subtree: true });
  });
});
const frames = [], marks = [], waits = [];
const cdp = await context.newCDPSession(p);
let n = 0, started = false;
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  if (!started) return;
  const name = String(n++).padStart(5, "0") + ".jpg";
  writeFileSync(`${dir}/${name}`, Buffer.from(data, "base64"));
  frames.push([name, metadata.timestamp]);
});
const now = () => Date.now() / 1000,
  hold = (s) => p.waitForTimeout(s * 1000),
  mark = (name) => (marks.push([name, now()]), console.log(name));
let at = [720, 500];
async function move(target, dx = 0.5, dy = 0.5) {
  let b = await target.boundingBox();
  if (b.y < 0 || b.y + b.height > 810) {
    await scrollTo(Math.max(0, b.y + (await p.evaluate(() => scrollY)) - 300), 0.9);
    b = await target.boundingBox();
  }
  const to = [b.x + b.width * dx, b.y + b.height * dy],
    from = at,
    steps = 26;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps, e = u * u * (3 - 2 * u);
    await p.mouse.move(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e);
    await p.waitForTimeout(14);
  }
  at = to;
}
async function click(target, dx, dy) {
  await move(target, dx, dy);
  await hold(0.18);
  await p.mouse.down();
  await p.mouse.up();
}
/** Click, then wait for the network. The wait is cut from the film. */
async function chainClick(target, done) {
  await click(target);
  await hold(0.7);
  const a = now();
  await done();
  waits.push([a, now()]);
  await hold(0.2);
}
async function scrollTo(y, s) {
  await p.evaluate(
    ([y, ms]) =>
      new Promise((done) => {
        const from = scrollY, t0 = performance.now();
        const f = (t) => {
          const u = Math.min(1, (t - t0) / ms), e = u * u * (3 - 2 * u);
          scrollTo(0, from + (y - from) * e);
          u < 1 ? requestAnimationFrame(f) : done();
        };
        requestAnimationFrame(f);
      }),
    [y, s * 1000],
  );
}
const button = (name, root = p) => root.getByRole("button", { name });
try {
  await p.goto("http://127.0.0.1:5173/");
  await p.locator(".water svg").waitFor();
  await hold(2);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 93, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  started = true;
  await p.mouse.move(...at);
  mark("intro");
  await hold(4);
  mark("tvl");
  const top = await p.locator(".water").evaluate((e) => e.getBoundingClientRect().top + scrollY);
  await scrollTo(top - 40, 1.4);
  await hold(4);
  mark("pick");
  await click(p.locator("header").getByRole("link", { name: "Markets" }));
  await p.locator(".marketList").waitFor();
  await hold(0.6);
  await click(p.getByLabel("Search protocols"), 0.2);
  await p.keyboard.type("morpho", { delay: 110 });
  await hold(0.6);
  await click(p.locator(".marketList button").first(), 0.3);
  await p.locator(".plot svg").waitFor();
  mark("chart");
  await hold(0.8);
  await click(button("1Y"));
  await hold(3);
  mark("connect");
  await click(p.locator("header .wallet"));
  const varial = p.getByText("Varial", { exact: true }).first();
  await varial.waitFor();
  await hold(0.8);
  await click(varial);
  await button("Activate account").waitFor();
  await hold(0.8);
  mark("funds");
  const faucet = button(/get \$10,000/i);
  await chainClick(button("Activate account"), () => faucet.waitFor());
  await hold(0.5);
  await chainClick(faucet, () => p.getByLabel("Deposit amount").waitFor());
  await hold(0.8);
  mark("deposit");
  await chainClick(p.locator("form.funds button[type=submit]"), () => p.getByText("$1,000.00 deposited").waitFor());
  await hold(1.2);
  await click(p.getByLabel("Close dialog"));
  mark("side");
  const t = p.locator(".ticket");
  await click(t.locator(".sides .short"));
  await hold(0.9);
  await click(t.locator(".sides .long"));
  await hold(0.9);
  await click(t.locator(".leverage button").nth(1));
  await hold(1.6);
  mark("open");
  const row = p.locator("tbody tr").first();
  await chainClick(button(/^open long/i), () => row.waitFor());
  mark("position");
  await scrollTo(150, 0.8);
  await hold(5.5);
  mark("close");
  await click(row.getByRole("button", { name: "Close" }));
  await button("Confirm close").waitFor();
  await hold(1);
  await chainClick(button("Confirm close"), () => p.getByRole("link", { name: "Closed" }).waitFor());
  await hold(1.6);
  mark("withdraw");
  await click(button(/deposit or withdraw/i));
  await hold(0.6);
  await click(p.getByRole("button", { name: "Withdraw", exact: true }).first());
  await hold(0.4);
  await click(button("Max").last());
  await hold(0.6);
  await chainClick(p.locator("form.funds button[type=submit]"), () => p.getByText(/withdrawn to your wallet/).waitFor());
  await hold(2.5);
  mark("end");
} catch (e) {
  await p.screenshot({ path: `${dir}/failure.png` });
  console.log("FAILED", e.message);
}
writeFileSync(`${dir}/log.json`, JSON.stringify({ frames, marks, waits }));
console.log(frames.length, "frames");
await browser.close();
