import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Coins,
  ExternalLink,
} from "lucide-react";
import { Row } from "./ui";
import { usd } from "./lib";
import { deposit, explorer, faucet, withdraw, type Live } from "./chain";
type Props = {
  live: Live;
  busy: boolean;
  run: (job: () => Promise<unknown>, message: string) => void;
  activate: () => void;
  disconnect: () => void;
  admin?: () => void;
};
export function Funds({ live, busy, run, activate, disconnect, admin }: Props) {
  const { address, wallet, xlm, desk } = live;
  const [out, setOut] = useState(false),
    [amount, set] = useState("1000");
  const cents = /^\d+(\.\d{0,2})?$/.test(amount)
      ? Math.round(Number(amount) * 100)
      : 0,
    max = out ? desk.available : wallet,
    error = !cents
      ? "Enter a dollar amount with up to two decimals."
      : cents > max
        ? `You have ${usd(max)} ${out ? "on Tide" : "in your wallet"}.`
        : "";
  if (xlm === null)
    return (
      <>
        <p>
          This is a new Testnet account. Activate it with free test XLM, which
          pays the network's fees. It has no real value.
        </p>
        <button className="primary" disabled={busy} onClick={activate}>
          {busy ? "Activating…" : "Activate account"}
        </button>
        <button className="outlineBtn mt-4 w-full" onClick={disconnect}>
          Disconnect
        </button>
      </>
    );
  return (
    <>
      <p className="break-all">
        <a
          className="blue"
          target="_blank"
          rel="noreferrer"
          href={explorer + "account/" + address}
        >
          {address} <ExternalLink size={12} className="inline" />
        </a>
      </p>
      <Row name="Available on Tide">{usd(desk.available)}</Row>
      <Row name="Test dollars in wallet">{usd(wallet)}</Row>
      <Row name="Test XLM for fees">
        {xlm.toLocaleString("en-US", { maximumFractionDigits: 1 })}
      </Row>
      {wallet === 0 && !out ? (
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(
              () => faucet(address),
              "$10,000 in test dollars added to your wallet",
            )
          }
        >
          <Coins size={18} />{" "}
          {busy ? "Confirm in your wallet…" : "Get $10,000 test dollars"}
        </button>
      ) : (
        <form
          className="funds"
          onSubmit={(e) => {
            e.preventDefault();
            if (error || busy) return;
            run(
              () => (out ? withdraw : deposit)(address, cents),
              `${usd(cents)} ${out ? "withdrawn to your wallet" : "deposited"}`,
            );
          }}
        >
          <div className="sides">
            {[false, true].map((o) => (
              <button
                type="button"
                key={String(o)}
                className="long"
                aria-pressed={out === o}
                onClick={() => setOut(o)}
              >
                {o ? "Withdraw" : "Deposit"}
              </button>
            ))}
          </div>
          <div className="amount mt-3">
            <span>$</span>
            <input
              aria-label={out ? "Withdraw amount" : "Deposit amount"}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => set(e.target.value)}
            />
            <button
              type="button"
              className="mini"
              onClick={() => set(String(max / 100))}
            >
              Max
            </button>
          </div>
          {error && (
            <p role="alert" className="down text-xs mt-2">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={!!error || busy}>
            {out ? (
              <ArrowUpFromLine size={18} />
            ) : (
              <ArrowDownToLine size={18} />
            )}
            {busy ? "Confirm in your wallet…" : out ? "Withdraw" : "Deposit"}
          </button>
        </form>
      )}
      {admin && (
        <button className="outlineBtn mt-4 w-full" onClick={admin}>
          {live.pendingAdmin === address
            ? "You are invited to be admin"
            : "Admin controls"}
        </button>
      )}
      <button className="outlineBtn mt-4 w-full" onClick={disconnect}>
        Disconnect
      </button>
    </>
  );
}
