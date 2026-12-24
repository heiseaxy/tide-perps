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
  away,
  cents,
  clock,
  color,
  compact,
  fee,
  rate,
  signed,
  tvl,
  usd,
  stats,
  liquidation,
  type Desk,
  type Market,
  type Side,
} from "./lib";
import { contractUrl, open, type Exits, type Live, type Panel } from "./chain";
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
      <Stat name="30d range">
        {tvl(low)} – {tvl(high)}
      </Stat>
      <Stat name="Open interest">
        <span title="Long / short">
          <span className="up">{compact(m.long)}</span>{" "}
          <span className="down">{compact(m.short)}</span>
        </span>
      </Stat>
      <Stat name="Funding / hour">
        <span title="What longs pay shorts; the other way round if negative">
          {rate(m.funding)}
        </span>
      </Stat>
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
                : m.moving
                  ? "Large move, orders wait until it is fully posted · last TVL"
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
/** Take profit and stop loss as TVL moves from `mark`, in percent. */
export function ExitFields({
  mark,
  long,
  text,
  set,
}: {
  mark: number;
  long: boolean;
  text: [string, string];
  set: (text: [string, string]) => void;
}) {
  return (
    <div className="exits">
      {(["Take profit", "Stop loss"] as const).map((name, i) => {
        const up = long === (i === 0),
          percent = Number(text[i]);
        return (
          <label key={name}>
            {name}
            <span className="amount">
              <span>{up ? "+" : "−"}</span>
              <input
                aria-label={name + " percent"}
                inputMode="decimal"
                autoComplete="off"
                placeholder="None"
                value={text[i]}
                onChange={(e) =>
                  set(
                    text.map((t, j) => (j === i ? e.target.value : t)) as [
                      string,
                      string,
                    ],
                  )
                }
              />
              <span>%</span>
            </span>
            <small>
              {percent > 0 ? tvl(away(mark, up, percent)) : "TVL move"}
            </small>
          </label>
        );
      })}
    </div>
  );
}
/** The typed percentages as marks, or null if one cannot be used. */
export function exitMarks(
  mark: number,
  long: boolean,
  text: [string, string],
): Exits | null {
  const [take, stop] = text.map((t, i) => {
    const up = long === (i === 0);
    if (!t.trim()) return 0;
    return /^\d+(\.\d*)?$/.test(t) && Number(t) > 0 && (up || Number(t) < 100)
      ? away(mark, up, Number(t))
      : NaN;
  });
  return take >= 0 && stop >= 0 ? { take, stop } : null;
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
    [lev, leverage] = useState(1),
    [exits, setExits] = useState<[string, string]>();
  const margin = cents(amount),
    valid = margin >= 100 && margin <= 1000000,
    size = valid ? margin * lev : 0,
    long = side === "long",
    // Leaves enough for the opening fee.
    max = Math.min(
      1000000,
      Math.max(0, Math.floor(d.available / (1 + lev * 0.0005)) - 1),
    ),
    cost = margin + fee(size),
    marks = exitMarks(m.mark, long, exits ?? ["", ""]),
    pays = m.funding * (long ? 1 : -1),
    // Growing the larger side stops at the gap limit; both sides together at twice that.
    after = Math.abs(m.long - m.short + (long ? size : -size)),
    full =
      m.long + m.short + size > m.gap * 2 ||
      (after > m.gap && after > Math.abs(m.long - m.short));
  // Without a wallet or enough balance, the main button leads to the missing step.
  const needsFunds = !address || d.available < Math.max(valid ? cost : 0, 101);
  const err = !valid
    ? "Enter $1 to $10,000 with up to two decimals."
    : address && needsFunds
      ? "More than your balance on Tide. Deposit to trade."
      : full
        ? "Over this market's open interest limit. Try a smaller size or the other side."
        : !marks
          ? "Enter exits as percentages above 0, or leave them empty."
          : "";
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
              () => open(address, m, side, margin, lev, marks!),
              `${m.name} ${side} placed. It opens at the next TVL`,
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
        <label className="toggle">
          <input
            type="checkbox"
            checked={!!exits}
            onChange={(e) => setExits(e.target.checked ? ["", ""] : undefined)}
          />
          Take profit / stop loss
        </label>
        {exits && (
          <ExitFields mark={m.mark} long={long} text={exits} set={setExits} />
        )}
        <div className="metrics">
          <Row name="Position size">{usd(size)}</Row>
          <Row name="Entry">Next TVL, now {tvl(m.mark)}</Row>
          <Row name="Liquidation TVL">
            {tvl(liquidation(m.mark, long, lev))}
          </Row>
          <Row name="Fee to open">{usd(fee(size))}</Row>
          <Row name={pays < 0 ? "Funding you earn" : "Funding you pay"}>
            {rate(Math.abs(pays)).replace("+", "")} / hour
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
  const { equity, margin, waiting, realized, unrealized } = account(d);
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
        {waiting > 0 && <Row name="Waiting orders">{usd(waiting)}</Row>}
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
