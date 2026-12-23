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
  cents,
  clock,
  color,
  signed,
  tvl,
  usd,
  stats,
  liquidation,
  type Desk,
  type Market,
  type Side,
} from "./lib";
import { contractUrl, open, type Live, type Panel } from "./chain";
import { Delta, Row, Stat, Token } from "./ui";
import Chart from "./Chart";
export function Horizon({ m, choose }: { m: Market; choose: () => void }) {
  const { high, low } = stats(m);
  return (
    <div className="summary">
      <button
        className="instrumentName"
        onClick={choose}
        aria-label="Choose market"
      >
        <Token id={m.id} size={46} />
        <strong className="display">{m.name} TVL</strong>
        <ChevronDown size={22} />
      </button>
      <Stat name="Mark">{tvl(m.mark)}</Stat>
      <Stat name="Today (UTC)">
        <Delta m={m} />
      </Stat>
      <Stat name="30d high">{tvl(high)}</Stat>
      <Stat name="30d low">{tvl(low)}</Stat>
    </div>
  );
}
export function Instrument({ m, live }: { m: Market; live: Live }) {
  const off = m.stale || m.halted || live.paused;
  return (
    <section className="panel instrument">
      <Chart
        m={m}
        positions={live.desk.positions.filter((p) => p.market === m.id)}
      />
      <div className="feedbar">
        <span className={off ? "down" : ""}>
          {live.paused
            ? "Trading paused · last TVL"
            : m.stale
              ? "Feed out of date, trading paused · last"
              : m.halted
                ? "New positions halted · last TVL"
                : "TVL from DefiLlama · posted"}{" "}
          {clock(m.at)}
        </span>
        <a href={contractUrl} target="_blank" rel="noreferrer">
          View contract
        </a>
      </div>
    </section>
  );
}
export function Ticket({
  m,
  live,
  busy,
  run,
  fund,
  opened,
  guide,
}: Panel & {
  m: Market;
  fund: () => void;
  opened: () => void;
  guide: () => void;
}) {
  const { address, desk: d } = live;
  const [side, select] = useState<Side>("long"),
    [amount, set] = useState("100"),
    [lev, leverage] = useState(1);
  const margin = cents(amount),
    valid = margin >= 100 && margin <= 1000000,
    size = valid ? margin * lev : 0,
    long = side === "long",
    max = Math.min(1000000, d.available);
  // Without a wallet or enough balance, the main button leads to the missing step.
  const needsFunds =
    !address || d.available < Math.max(valid ? margin : 0, 100);
  const err = !valid
    ? "Enter $1 to $10,000 with up to two decimals."
    : address && needsFunds
      ? "More than your balance on Tide. Deposit to trade."
      : "";
  const swing = (up: boolean) => (
    <span className={up === long ? "up" : "down"}>
      {signed(Math.round(size / 20) * (up === long ? 1 : -1))}
    </span>
  );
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
          if (needsFunds) fund();
          else if (!err)
            run(
              () => open(address, m, side, margin, lev),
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
          <Row name="Liquidation TVL">
            {tvl(liquidation(m.mark, long, lev))}
          </Row>
          <Row name="TVL +5% / −5%">
            {swing(true)} / {swing(false)}
          </Row>
        </div>
        <button
          type="submit"
          disabled={
            busy ||
            (!needsFunds && (!!err || m.stale || m.halted || live.paused))
          }
          className={"primary " + (needsFunds ? "" : side)}
        >
          {needsFunds ? (
            address ? (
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
        <div className="net">
          <FlaskConical size={14} />
          Stellar Testnet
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
