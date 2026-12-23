import { useState } from "react";
import { Row } from "./ui";
import { cents, usd } from "./lib";
import { admin, type Panel } from "./chain";
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-6);
/** Shown only to the contract's admin, or to the wallet invited to become it. */
export function Admin({ live, busy, run }: Panel) {
  const { address, pool, free, paused } = live;
  const [amount, set] = useState(""),
    [to, setTo] = useState(""),
    [protocol, setProtocol] = useState("");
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
  const amountCents = cents(amount);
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
          disabled={busy || !amountCents || amountCents > live.wallet}
          onClick={() =>
            run(
              () => admin.fund(address, amountCents),
              `${usd(amountCents)} added to the pool`,
            )
          }
        >
          Add to pool
        </button>
        <button
          className="outlineBtn w-full"
          disabled={busy || !amountCents || amountCents > free}
          onClick={() =>
            run(
              () => admin.defund(address, amountCents),
              `${usd(amountCents)} sent to your wallet`,
            )
          }
        >
          Take from pool
        </button>
      </div>
      <h3 className="mt-4 mb-3">Markets</h3>
      <div className="amount">
        <input
          aria-label="Protocol to add"
          placeholder="DefiLlama link or name, e.g. pendle"
          className="text-xs"
          autoComplete="off"
          value={protocol}
          onChange={(e) => setProtocol(e.target.value)}
        />
      </div>
      <button
        className="outlineBtn w-full mt-3"
        disabled={busy || !protocol.trim()}
        onClick={() =>
          run(
            () => admin.addMarket(address, protocol),
            (slug) => `${slug} added. It opens in about 10 minutes`,
            () => setProtocol(""),
          )
        }
      >
        Add market
      </button>
      {live.waiting.map((slug) => (
        <Row key={slug} name={slug}>
          Waiting for its first TVL
        </Row>
      ))}
      {live.desk.markets.map((m) => (
        <Row key={m.id} name={m.name}>
          <button
            className="mini"
            disabled={busy}
            onClick={() =>
              run(
                () => admin.halt(address, m.index, !m.halted),
                m.halted
                  ? `${m.name} reopened`
                  : `New ${m.name} positions halted`,
              )
            }
          >
            {m.halted ? "Reopen" : "Halt"}
          </button>
        </Row>
      ))}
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
