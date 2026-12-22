import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  FlaskConical,
  RefreshCw,
  SlidersHorizontal,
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
  type Act,
  type Desk,
  type Market,
  type Side,
} from "./lib";
import { Delta, Modal, Row, Stat, Token } from "./ui";
import Chart from "./Chart";
/** What the Testnet desk adds to the practice one. */
export type Net = {
  connected: boolean;
  stale: boolean;
  marksAt: number;
  contractUrl: string;
  fund: () => void;
};
type Props = {
  net?: Net;
  move: string;
  m: Market;
  d: Desk;
  busy: boolean;
  act: Act;
};
const moveBps = (text: string) =>
  /^\d{1,2}(\.\d{0,2})?$/.test(text) ? Math.round(Number(text) * 100) : NaN;
export function Instrument({
  m,
  act,
  busy,
  choose,
  move,
  setMove,
  net,
}: Props & { choose: () => void; setMove: (v: string) => void }) {
  const { high, low } = stats(m),
    demo = m.mode === "demo";
  const [settings, show] = useState(false);
  const bps = moveBps(move);
  function shift(sign: number) {
    act(
      "/move",
      { market: m.id, bps: sign * bps },
      `Simulated ${m.name} TVL ${sign === 1 ? "+" : "−"}${bps / 100}%`,
    );
  }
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
        <Stat name={demo ? "24h change" : net ? "Today (UTC)" : "Change"}>
          <Delta m={m} />
        </Stat>
        <Stat name={demo ? "24h high" : net ? "30d high" : "High"}>
          {tvl(high)}
        </Stat>
        <Stat name={demo ? "24h low" : net ? "30d low" : "Low"}>
          {tvl(low)}
        </Stat>
      </div>
      <Chart m={m} />
      {net ? (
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
      ) : (
        <div className="simbar">
          <button className="feed" onClick={() => show(true)}>
            <SlidersHorizontal size={15} />
            {demo
              ? "Simulated feed"
              : m.mode === "scenario"
                ? "Saved TVL · Simulation"
                : "DefiLlama snapshot"}{" "}
            <ChevronDown size={14} />
          </button>
          {m.mode !== "snapshot" ? (
            <div className="flex items-center gap-2">
              <span>Move TVL</span>
              <div className="amountPct">
                <input
                  aria-label="TVL move percent"
                  inputMode="decimal"
                  value={move}
                  onChange={(e) => setMove(e.target.value)}
                />
                %
              </div>
              {[-1, 1].map((s) => (
                <button
                  aria-label={s === 1 ? "Raise TVL" : "Lower TVL"}
                  className={s === 1 ? "positive" : "negative"}
                  key={s}
                  disabled={
                    busy || !Number.isFinite(bps) || bps < 1 || bps > 9000
                  }
                  onClick={() => shift(s)}
                >
                  {s === 1 ? (
                    <ArrowUpRight size={16} />
                  ) : (
                    <ArrowDownRight size={16} />
                  )}
                  {s === 1 ? "Up" : "Down"}
                </button>
              ))}
              {(!Number.isFinite(bps) || bps < 1 || bps > 9000) && (
                <span className="down">0.01–90%</span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span>Fetched {new Date(m.asOf).toLocaleString()}</span>
              <button
                className="outlineBtn"
                onClick={() =>
                  act(
                    "/feed",
                    { mode: "snapshot", market: m.id },
                    "Snapshot checked · cached for 60 seconds",
                  )
                }
                disabled={busy}
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
          )}
        </div>
      )}
      {settings && (
        <Modal title="TVL source" close={() => show(false)}>
          <p>
            The simulated feed uses fictional marks. Use Move TVL to test gains,
            losses or liquidation. Changes apply to your wallet only.
          </p>
          <p>
            DefiLlama mode starts a new chart with one USD observation. Refresh
            manually to add samples. Quotes can be cached for a minute, and
            trades use the last retrieved mark, even if stale.
          </p>
          <p>
            Close all {m.name} positions before changing sources. The current
            chart will be replaced.
          </p>
          <p>
            Saved TVL starts from a DefiLlama observation fetched December 22,
            2026. The source did not specify the observation time. Subsequent
            moves are simulated.
          </p>
          {(["demo", "scenario", "snapshot"] as const)
            .filter((mode) => mode !== m.mode)
            .map((mode) => (
              <button
                key={mode}
                className="outlineBtn w-full mt-3"
                disabled={busy}
                onClick={() =>
                  act("/feed", { market: m.id, mode }, "Source changed", () =>
                    show(false),
                  )
                }
              >
                {mode === "demo"
                  ? "Restore simulated feed"
                  : mode === "scenario"
                    ? "Simulate from saved TVL"
                    : "Fetch DefiLlama snapshot"}
              </button>
            ))}
        </Modal>
      )}
    </section>
  );
}
export function Ticket({
  m,
  d,
  busy,
  act,
  opened,
  move,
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
    : net && !net.connected
      ? ""
      : margin > d.available
        ? net
          ? "More than your balance on Tide. Deposit to trade."
          : "Not enough available demo funds."
        : "";
  // Without a wallet or enough balance, the main button leads to the missing step.
  const needsFunds =
    !!net && (!net.connected || (valid && margin > d.available));
  const long = side === "long",
    size = valid ? margin * lev : 0,
    order = { side, margin, leverage: lev },
    limit = m.mark * (1 + ((long ? -1 : 1) * (net ? 0.9 : 1)) / lev);
  const max = Math.min(1000000, d.available);
  const bps = net || m.mode === "snapshot" ? 500 : moveBps(move);
  function estimate(sign: number) {
    const target = Math.round((m.mark * (10000 + sign * bps)) / 10000);
    if (!valid || target < 1 || target > 536870911) return "—";
    const pnl = Math.trunc(
      ((target - m.mark) * size * (long ? 1 : -1)) / m.mark,
    );
    return signed(Math.max(-margin, net ? Math.min(size, pnl) : pnl));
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
          if (needsFunds) net!.fund();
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
          <Row name="Liquidation TVL">{limit === 0 ? "$0.00" : tvl(limit)}</Row>
          {bps >= 1 && bps <= 9000 && (
            <Row name={`TVL +${bps / 100}% / −${bps / 100}%`}>
              <span className={long ? "up" : "down"}>{estimate(1)}</span> /{" "}
              <span className={long ? "down" : "up"}>{estimate(-1)}</span>
            </Row>
          )}
        </div>
        <button
          type="submit"
          disabled={busy || (!needsFunds && (!!err || !!net?.stale))}
          className={"primary " + (needsFunds ? "" : side)}
        >
          {needsFunds ? (
            net!.connected ? (
              "Deposit to trade"
            ) : (
              "Connect wallet"
            )
          ) : busy && net ? (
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
          {net ? "Stellar Testnet · No real funds" : "Practice · No real funds"}
        </div>
      </form>
    </section>
  );
}
export function Balance({
  d,
  live = false,
  fund,
}: {
  d: Desk;
  live?: boolean;
  fund?: () => void;
}) {
  const { equity, margin, realized, unrealized } = account(d);
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2 className="flex gap-2 items-center">
          <Wallet size={16} />
          Account
        </h2>
        <span className="tag">{live ? "Test dollars" : "Practice USD"}</span>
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
