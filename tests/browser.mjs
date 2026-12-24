// Real-browser tests. Needs `npm run dev` running and Google Chrome installed.
//   npm run test:ui       what a visitor sees
//   npm run test:testnet  the whole wallet journey with real Testnet transactions
// A stand-in answers the page in the wallet extension's own message format and signs with a
// throwaway key, so the site's real wallet code runs. It does not test the extension itself.
import { chromium } from "playwright-core";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { test } from "node:test";
import assert from "node:assert/strict";
const root = "http://127.0.0.1:5173/";
const shots = process.env.SHOTS;
async function page(browser, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport });
  const p = await context.newPage();
  p.problems = [];
  p.on("pageerror", (e) => p.problems.push(String(e)));
  p.shot = (name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
  return p;
}
const launch = () => chromium.launch({ channel: "chrome", headless: true });
const row = (p) => p.locator("tbody tr").first();

test(
  "visitor: home page, real TVL, a chart, a way to connect",
  { skip: !!process.env.TESTNET },
  async () => {
    const browser = await launch();
    try {
      const p = await page(browser);
      await p.goto(root);
      await p.getByRole("heading", { name: "Trade the tide" }).waitFor();
      await p.locator(".water svg").waitFor();
      assert.equal(await p.locator(".readout a").count(), 3);
      await p
        .locator(".hero")
        .getByRole("link", { name: "Open the desk" })
        .click();
      await p
        .locator(".ticket")
        .getByRole("button", { name: "Connect wallet" })
        .waitFor();
      await p.locator(".plot svg").waitFor();
      assert.equal(await p.locator(".level").count(), 0);
      await p.getByRole("link", { name: "Markets" }).click();
      await p.locator(".marketList button").nth(3).click();
      await p.locator(".summary").getByText("Uniswap TVL").waitFor();
      await p.getByRole("link", { name: "Technical paper" }).click();
      await p.getByRole("heading", { name: /total value locked/i }).waitFor();
      assert.equal(await p.locator(".doc section").count(), 10);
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
      p = await page(browser);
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
      await p.goto(root + "#/trade");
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
      await p.getByLabel("Take profit / stop loss").check();
      await p.getByLabel("Take profit percent").fill("20");
      await p.getByRole("button", { name: /^open long/i }).click();
      await p.locator(".pending").waitFor();
      step("order placed");
      await p.shot("4-waiting");
      await row(p).getByRole("button", { name: "Cancel" }).click();
      await p.getByText("Order cancelled").waitFor();
      step("cancelled");
      await p.getByRole("button", { name: /^open long/i }).click();
      await p.locator(".pending").waitFor();
      await row(p)
        .getByRole("button", { name: "Close" })
        .waitFor({ timeout: 180000 });
      assert.match(await row(p).textContent(), /Lido.*long 2×.*\$200\.00/);
      step("opened");
      const levels = await p.locator(".level text").allTextContents();
      assert.equal(levels.length, 3);
      assert.ok(
        levels.some((t) => /^Take profit · Long 2×/.test(t)),
        levels.join(),
      );
      assert.ok(
        levels.some((t) => /^Entry · Long 2×/.test(t)),
        levels.join(),
      );
      assert.ok(
        levels.some((t) => /^Liquidation · Long 2×/.test(t)),
        levels.join(),
      );
      await p.shot("4b-position");
      await row(p).getByRole("button", { name: "TP/SL" }).click();
      await p.locator("dialog").getByLabel("Stop loss percent").fill("10");
      await p.shot("4c-exits");
      await p.getByRole("button", { name: "Save" }).click();
      await p.getByText("Exits saved").waitFor();
      step("exits changed");
      await p.reload();
      await row(p).getByRole("button", { name: "Close" }).click();
      step("still connected after reload");
      await p.getByRole("button", { name: "Confirm close" }).click();
      await p.locator(".book").getByText("Closes at the next TVL").waitFor();
      await p
        .getByText("No open positions. Choose a market to start.")
        .waitFor({ timeout: 180000 });
      await p.getByRole("button", { name: "Trade history" }).click();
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
      assert.equal(await p.locator("dialog [role=alert]").count(), 0);
      assert.deepEqual(p.problems, []);
    } catch (e) {
      await p?.screenshot({ path: (shots || ".") + "/failure.png" });
      throw e;
    } finally {
      await browser.close();
    }
  },
);
