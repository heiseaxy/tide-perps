import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  FlaskConical,
  Wallet,
  Info,
} from "lucide-react";
import {
  account,
  color,
  signed,
  tvl,
  usd,
  stats,
  liquidation,
  type Act,
  type Desk,
  type Market,
  type Side,
} from "./lib";
import { Delta, Row, Stat, Token } from "./ui";
import Chart from "./Chart";
export type Net = {
  connected: boolean;
  stale: boolean;
  marksAt: number;
  contractUrl: string;
  fund: () => void;
};
type Props = {
  net: Net;
  m: Market;
  d: Desk;
  busy: boolean;
  act: Act;
};
export function Instrument({
  m,
  d,
  choose,
  net,
}: Pick<Props, "m" | "d" | "net"> & { choose: () => void }) {
  const { high, low } = stats(m);
  return (
    <section className="panel instrument">
      <div className="summary">
        <button
          className="instrumentName"
          onClick={choose}
          aria-label="Choose market"
        >
          <Token id={m.id} size={41} />
          <span>
            <strong>{m.name} TVL</strong>
            <small>{m.id}-PERP</small>
          </span>
          <ChevronDown size={17} />
        </button>
        <Stat name="Mark TVL">{tvl(m.mark)}</Stat>
        <Stat name="Today (UTC)">
          <Delta m={m} />
        </Stat>
        <Stat name="30d high">{tvl(high)}</Stat>
        <Stat name="30d low">{tvl(low)}</Stat>
      </div>
      <Chart m={m} positions={d.positions.filter((p) => p.market === m.id)} />
      <div className="simbar">
        <span className={net.stale ? "down" : ""}>
          {net.stale
            ? "Feed out of date, trading paused · last"
            : "TVL from DefiLlama · posted"}{" "}
          {new Date(net.marksAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
        <a
          className="feed mini"
          href={net.contractUrl}
          target="_blank"
          rel="noreferrer"
        >
          View contract
        </a>
      </div>
    </section>
  );
}
export function Ticket({
  m,
  d,
  busy,
  act,
  opened,
  net,
  guide,
}: Props & {
  opened: () => void;
  guide: () => void;
}) {
  const [side, select] = useState<Side>("long"),
    [amount, set] = useState("100"),
    [lev, leverage] = useState(1);
  const margin = Math.round(Number(amount) * 100),
    valid =
      /^\d+(\.\d{0,2})?$/.test(amount) && margin >= 100 && margin <= 1000000;
  const err = !valid
    ? "Enter $1 to $10,000 with up to two decimals."
    : !net.connected
      ? ""
      : margin > d.available
        ? "More than your balance on Tide. Deposit to trade."
        : "";
  // Without a wallet or enough balance, the main button leads to the missing step.
  const needsFunds = !net.connected || (valid && margin > d.available);
  const long = side === "long",
    size = valid ? margin * lev : 0,
    order = { side, margin, leverage: lev },
    limit = liquidation(m.mark, long, lev);
  const max = Math.min(1000000, d.available);
  const bps = 500;
  function estimate(sign: number) {
    const target = Math.round((m.mark * (10000 + sign * bps)) / 10000);
    if (!valid || target < 1) return "—";
    const pnl = Math.round(
      ((target - m.mark) * size * (long ? 1 : -1)) / m.mark,
    );
    return signed(Math.max(-margin, Math.min(size, pnl)));
  }
  return (
    <section className="panel ticket">
      <div className="sectionHead">
        <h2>Place order</h2>
        <button className="mini" onClick={guide}>
          Isolated <Info size={14} />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (needsFunds) net.fund();
          else if (!err && !busy)
            act(
              "/orders",
              { ...order, market: m.id },
              `${m.name} ${side} opened · ${usd(size)} exposure`,
              opened,
            );
        }}
      >
        <div className="sides">
          {(["long", "short"] as const).map((s) => (
            <button
              type="button"
              key={s}
              className={s}
              aria-pressed={side === s}
              onClick={() => select(s)}
            >
              {s === "long" ? (
                <ArrowUpRight size={19} />
              ) : (
                <ArrowDownRight size={19} />
              )}
              {s}
            </button>
          ))}
        </div>
        <div className="between">
          <label htmlFor="amount">Margin</label>
          <span>
            Available <b>{usd(d.available)}</b>
          </span>
        </div>
        <div className="amount">
          <span>$</span>
          <input
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => set(e.target.value)}
            aria-invalid={!!err}
          />
          <span>USD</span>
        </div>
        <div className="presets">
          {[25, 50, 100, 500, "Max"].map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={typeof n === "number" && margin === n * 100}
              onClick={() => set(String(n === "Max" ? max / 100 : n))}
            >
              {n === "Max" ? n : `$${n}`}
            </button>
          ))}
        </div>
        {err && (
          <p role="alert" className="down text-xs mt-2">
            {err}
          </p>
        )}
        <div className="between">
          <label>Leverage</label>
          <b className="blue">{lev}×</b>
        </div>
        <div className="leverage">
          {[1, 2, 3, 4, 5].map((i) => (
            <button
              type="button"
              key={i}
              aria-pressed={i === lev}
              onClick={() => leverage(i)}
            >
              {i}×
            </button>
          ))}
        </div>
        <div className="metrics">
          <Row name="Position size">{usd(size)}</Row>
          <Row name="Entry TVL">{tvl(m.mark)}</Row>
          <Row name="Liquidation TVL">{tvl(limit)}</Row>
          <Row name={`TVL +${bps / 100}% / −${bps / 100}%`}>
            <span className={long ? "up" : "down"}>{estimate(1)}</span> /{" "}
            <span className={long ? "down" : "up"}>{estimate(-1)}</span>
          </Row>
        </div>
        <button
          type="submit"
          disabled={busy || (!needsFunds && (!!err || net.stale))}
          className={"primary " + (needsFunds ? "" : side)}
        >
          {needsFunds ? (
            net.connected ? (
              "Deposit to trade"
            ) : (
              "Connect wallet"
            )
          ) : busy ? (
            "Confirm in your wallet…"
          ) : (
            <>
              {long ? <ArrowUpRight size={20} /> : <ArrowDownRight size={20} />}
              Open {side} · {m.id}
            </>
          )}
        </button>
        <div className="paper">
          <FlaskConical size={14} />
          Stellar Testnet · No real funds
        </div>
      </form>
    </section>
  );
}
export function Balance({ d, fund }: { d: Desk; fund?: () => void }) {
  const { equity, margin, realized, unrealized } = account(d);
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2 className="flex gap-2 items-center">
          <Wallet size={16} />
          Account
        </h2>
        <span className="tag">Test dollars</span>
      </div>
      <div className="account">
        <Row name="Equity">{usd(equity)}</Row>
        <Row name="Available">{usd(d.available)}</Row>
        <Row name="Margin in use">{usd(margin)}</Row>
        <Row name="Unrealized P&L">
          <span className={color(unrealized)}>{signed(unrealized)}</span>
        </Row>
        <Row name="Realized P&L">
          <span className={color(realized)}>{signed(realized)}</span>
        </Row>
        {fund && (
          <button className="outlineBtn mt-4 w-full" onClick={fund}>
            Deposit or withdraw
          </button>
        )}
      </div>
    </section>
  );
}
