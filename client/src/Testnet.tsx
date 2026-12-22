import { useState } from "react";
import { type Desk, type Market, usd, tvl, signed } from "./lib";
import { Row } from "./ui";
import type { Order } from "./Trade";
export function Testnet({
  m,
  d,
  order,
}: {
  m: Market;
  d: Desk;
  order?: Order;
}) {
  const [wallet, set] = useState(""),
    [position, store] = useState(0n),
    [pending, wait] = useState(false),
    [info, msg] = useState("");
  if (!import.meta.env.VITE_CONTRACT_ID)
    return (
      <>
        <p>
          <b>Local mode · contract not deployed</b>
        </p>
        <p>
          Your positions settle locally using the compiled Stellar Soroban
          contract’s quote function. SQLite stores demo balances. Nothing is
          submitted to a network.
        </p>
        <p>
          To try the separate Testnet sandbox, follow contracts/README.md, set
          VITE_CONTRACT_ID and restart the client. Use a Testnet-only Freighter
          wallet.
        </p>
      </>
    );
  const id = Number(position >> 53n),
    current = d.markets[id],
    flags = Number((position >> 49n) & 15n),
    margin = Number((position >> 29n) & 1048575n),
    entry = Number(position & 536870911n);
  async function invoke(method: "position" | "open" | "close") {
    wait(true);
    msg("");
    try {
      const { interact } = await import("./stellar");
      const args =
        method === "position"
          ? []
          : method === "close"
            ? [current.mark]
            : [
                m.mark,
                order!.margin,
                d.markets.indexOf(m) * 16 +
                  (order!.side === "short" ? 8 : 0) +
                  order!.leverage,
              ];
      const response = await interact(
        method,
        args,
        method === "position" ? undefined : wallet,
      );
      set(response.address);
      store(method === "close" ? 0n : response.value);
      msg(
        method === "position"
          ? "Position checked."
          : `${method === "open" ? "Opened" : `Closed: ${signed(Number(response.value))}`} · ${response.hash}`,
      );
    } catch (e) {
      msg(e instanceof Error ? e.message : "Testnet request failed.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p>
        Independent Testnet sandbox. One paper position per address. TVL comes
        from this desk, not a verified oracle. No token transfers or demo
        balance changes. Testnet fees apply.
      </p>
      <p className="break-all">Contract: {import.meta.env.VITE_CONTRACT_ID}</p>
      <button
        disabled={pending}
        className="outlineBtn w-full"
        onClick={() => invoke("position")}
      >
        {wallet ? "Recheck position" : "Connect Freighter · Testnet"}
      </button>
      {wallet && (
        <>
          <p className="break-all">{wallet}</p>
          {position !== 0n ? (
            <>
              <Row name={`${current.name} ${flags & 8 ? "short" : "long"}`}>
                {usd(margin)} × {flags & 7}
              </Row>
              <Row name="Entry → exit">
                {tvl(entry)} → {tvl(current.mark)}
              </Row>
              <button
                className="primary"
                disabled={pending}
                onClick={() => invoke("close")}
              >
                Sign Testnet close
              </button>
            </>
          ) : order ? (
            <>
              <Row name={`${m.name} ${order.side} at ${tvl(m.mark)}`}>
                {usd(order.margin)} × {order.leverage}
              </Row>
              <button
                className="primary"
                disabled={pending}
                onClick={() => invoke("open")}
              >
                Sign Testnet open
              </button>
            </>
          ) : (
            <p>
              No open position. Choose Separate Testnet order in the order
              ticket.
            </p>
          )}
        </>
      )}
      <p role="status" className="break-all">
        {pending ? "Waiting for wallet or ledger…" : info}
      </p>
    </>
  );
}
