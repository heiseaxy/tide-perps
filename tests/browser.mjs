// Real-browser tests. Needs `npm run dev` running and Google Chrome installed.
//   npm run test:ui       practice mode, no network
//   npm run test:testnet  the whole wallet journey with real Testnet transactions
// A stand-in answers the page in the wallet extension's own message format and signs with a
// throwaway key, so the site's real wallet code runs. It does not test the extension itself.
import { chromium } from "playwright-core";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { test } from "node:test";
import assert from "node:assert/strict";
const root = "http://127.0.0.1:5173/";
const shots = process.env.SHOTS;
async function page(browser, mode, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport });
  const p = await context.newPage();
  p.problems = [];
  p.on("pageerror", (e) => p.problems.push(String(e)));
  await p.addInitScript((m) => localStorage.setItem("tide.mode", m), mode);
  p.shot = (name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
  return p;
}
const launch = () => chromium.launch({ channel: "chrome", headless: true });
const row = (p) => p.locator("tbody tr").first();

test(
  "practice: open, move, close, saved feed, short, portfolio",
  { skip: !!process.env.TESTNET },
  async () => {
    const browser = await launch();
    try {
      const p = await page(browser, "practice");
      await p.goto(root);
      await p.getByRole("button", { name: /^open long/i }).click();
      await p.waitForFunction(
        () => document.querySelectorAll("tbody tr").length === 3,
      );
      await p.getByLabel("Raise TVL").click();
      await p.waitForFunction(() =>
        document.querySelector("tbody tr").textContent.includes("+$5.00"),
      );
      await row(p).getByRole("button", { name: "Close" }).click();
      await p.getByRole("button", { name: "Confirm close" }).click();
      await p.waitForFunction(() =>
        document.querySelector("tbody tr").textContent.includes("Closed"),
      );
      assert.match(await row(p).textContent(), /\+\$5\.00/);
      await p.getByRole("button", { name: /simulated feed/i }).click();
      await p.getByRole("button", { name: /simulate from saved/i }).click();
      await p.getByText("Saved starting TVL").waitFor();
      await p.getByRole("link", { name: "Markets" }).click();
      await p.locator(".marketList button").nth(3).click();
      await p.getByRole("button", { name: "short", exact: true }).click();
      await p.getByRole("button", { name: /^open short/i }).click();
      await p.waitForFunction(() =>
        document.querySelector("tbody tr").textContent.includes("Uniswap"),
      );
      await p.getByRole("link", { name: "Portfolio" }).click();
      await p.locator(".portfolio").waitFor();
      assert.equal(await p.locator("[role=alert]").count(), 0);
      assert.deepEqual(p.problems, []);
    } finally {
      await browser.close();
    }
  },
);

test(
  "Testnet: connect, activate, faucet, deposit, trade, reload, close, withdraw",
  { skip: !process.env.TESTNET },
  async () => {
    const browser = await launch(),
      key = Keypair.random();
    let decline = false,
      p;
    const step = (name) =>
      console.log(((Date.now() - began) / 1000).toFixed(0) + "s", name);
    const began = Date.now();
    try {
      p = await page(browser, "live");
      await p.exposeFunction("standInWallet", (m) => {
        if (m.type === "REQUEST_CONNECTION_STATUS")
          return { isConnected: true };
        if (m.type === "REQUEST_ALLOWED_STATUS") return { isAllowed: true };
        if (m.type === "REQUEST_ACCESS" || m.type === "REQUEST_PUBLIC_KEY")
          return { publicKey: key.publicKey() };
        if (
          m.type === "REQUEST_NETWORK_DETAILS" ||
          m.type === "REQUEST_NETWORK"
        )
          return {
            networkDetails: {
              network: "TESTNET",
              networkPassphrase: Networks.TESTNET,
            },
          };
        if (m.type === "SUBMIT_TRANSACTION") {
          if (decline)
            return {
              apiError: {
                code: -4,
                message: "The user rejected this request.",
              },
            };
          assert.equal(m.networkPassphrase, Networks.TESTNET);
          const tx = TransactionBuilder.fromXDR(
            m.transactionXdr,
            Networks.TESTNET,
          );
          tx.sign(key);
          console.log("   network fee at most", Number(tx.fee) / 1e7, "XLM");
          return {
            signedTransaction: tx.toXDR(),
            signerAddress: key.publicKey(),
          };
        }
        return {};
      });
      await p.addInitScript(() =>
        window.addEventListener("message", async (e) => {
          if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
          const { messageId, ...m } = e.data;
          const answer = await window.standInWallet(m);
          window.postMessage(
            {
              source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
              messagedId: messageId,
              ...answer,
            },
            location.origin,
          );
        }),
      );
      p.setDefaultTimeout(45000);
      await p.goto(root);
      await p
        .locator(".ticket")
        .getByRole("button", { name: "Connect wallet" })
        .waitFor();
      await p.shot("1-visitor");
      await p
        .locator(".ticket")
        .getByRole("button", { name: "Connect wallet" })
        .click();
      await p.getByText("Varial", { exact: true }).first().waitFor();
      await p.shot("2-wallets");
      await p.getByText("Varial", { exact: true }).first().click();
      await p.getByRole("button", { name: "Activate account" }).click();
      step("connected");
      await p.getByRole("button", { name: /get \$10,000/i }).click();
      step("activated");
      await p.getByLabel("Deposit amount").waitFor();
      step("faucet");
      decline = true;
      await p.locator("form.funds button[type=submit]").click();
      await p.getByText("Cancelled in your wallet").waitFor();
      decline = false;
      await p.getByRole("button", { name: "Back to desk" }).click();
      await p.shot("3-funds");
      await p.locator("form.funds button[type=submit]").click();
      await p.getByText("$1,000.00 deposited").waitFor();
      step("deposited");
      await p.getByLabel("Close dialog").click();
      await p.locator(".leverage button").nth(1).click();
      await p.getByRole("button", { name: /^open long/i }).click();
      await row(p).waitFor();
      assert.match(await row(p).textContent(), /Lido.*long 2×.*\$200\.00/);
      step("opened");
      await p.shot("4-position");
      await p.reload();
      await row(p).getByRole("button", { name: "Close" }).click();
      step("still connected after reload");
      await p.getByRole("button", { name: "Confirm close" }).click();
      await p.getByRole("link", { name: "Closed" }).waitFor();
      step("closed, in history");
      await p.shot("5-history");
      await p.locator("header .wallet").click();
      await p
        .getByRole("button", { name: "Withdraw", exact: true })
        .first()
        .click();
      await p.getByRole("button", { name: "Max" }).last().click();
      await p.locator("form.funds button[type=submit]").click();
      await p.getByText(/withdrawn to your wallet/).waitFor();
      step("withdrawn");
      assert.match(
        await p.locator("dialog").textContent(),
        /Available on Tide\$0\.00/,
      );
      assert.deepEqual(p.problems, []);
    } catch (e) {
      await p?.screenshot({ path: (shots || ".") + "/failure.png" });
      throw e;
    } finally {
      await browser.close();
    }
  },
);
