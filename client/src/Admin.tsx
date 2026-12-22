import { useState } from "react";
import { Row } from "./ui";
import { usd } from "./lib";
import { admin, type Live } from "./chain";
type Props = {
  live: Live;
  busy: boolean;
  run: (job: () => Promise<unknown>, message: string) => void;
};
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-6);
/** Shown only to the contract's admin, or to the wallet invited to become it. */
export function Admin({ live, busy, run }: Props) {
  const { address, pool, free, paused } = live;
  const [amount, set] = useState(""),
    [to, setTo] = useState("");
  if (live.pendingAdmin === address)
    return (
      <>
        <p>
          This wallet has been invited to become the admin of Tide's contract.
          You would control the pool, the pause switch and the price feeder. The
          current admin loses that control as soon as you accept.
        </p>
        <Row name="Current admin">{short(live.admin)}</Row>
        <Row name="Pool">{usd(pool)}</Row>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(() => admin.accept(address), "This wallet is now the admin")
          }
        >
          {busy ? "Confirm in your wallet…" : "Accept admin role"}
        </button>
      </>
    );
  const cents = /^\d+(\.\d{0,2})?$/.test(amount)
    ? Math.round(Number(amount) * 100)
    : 0;
  return (
    <>
      <Row name="Pool">{usd(pool)}</Row>
      <Row name="Set aside for open positions">{usd(pool - free)}</Row>
      <Row name="You can take out">{usd(free)}</Row>
      <p>
        Traders' balances and margin are separate. The admin cannot touch them.
      </p>
      <div className="amount">
        <span>$</span>
        <input
          aria-label="Pool amount"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      <div className="flex gap-2 mt-3">
        <button
          className="outlineBtn w-full"
          disabled={busy || !cents || cents > live.wallet}
          onClick={() =>
            run(
              () => admin.fund(address, cents),
              `${usd(cents)} added to the pool`,
            )
          }
        >
          Add to pool
        </button>
        <button
          className="outlineBtn w-full"
          disabled={busy || !cents || cents > free}
          onClick={() =>
            run(
              () => admin.defund(address, cents),
              `${usd(cents)} sent to your wallet`,
            )
          }
        >
          Take from pool
        </button>
      </div>
      <button
        className="outlineBtn w-full mt-4"
        disabled={busy}
        onClick={() =>
          run(
            () => admin.pause(address, !paused),
            paused ? "Trading resumed" : "New deposits and trades paused",
          )
        }
      >
        {paused ? "Resume trading" : "Pause new deposits and trades"}
      </button>
      <div className="amount mt-4">
        <input
          aria-label="New admin address"
          placeholder="New admin address (G…)"
          className="text-xs"
          autoComplete="off"
          value={to}
          onChange={(e) => setTo(e.target.value.trim())}
        />
      </div>
      <button
        className="outlineBtn w-full mt-3"
        disabled={busy || !/^G[A-Z2-7]{55}$/.test(to) || to === address}
        onClick={() =>
          run(
            () => admin.propose(address, to),
            "Invited. You stay admin until they accept",
          )
        }
      >
        Hand over admin role
      </button>
      {live.pendingAdmin && (
        <Row name="Waiting for">{short(live.pendingAdmin)}</Row>
      )}
    </>
  );
}
