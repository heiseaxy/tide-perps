import { createRoot } from "react-dom/client";
import { useState, useRef, useEffect } from "react";
import {
  HashRouter,
  Link,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  ChevronDown,
  CircleHelp,
  Layers,
  Wallet,
  BriefcaseBusiness,
  CheckCircle2,
  X,
  Search,
  Orbit,
} from "lucide-react";
import {
  load,
  send,
  reset,
  usd,
  signed,
  color,
  tvl,
  account,
  percent,
  type Act,
  type Desk,
  type Market,
} from "./lib";
import { Delta, Modal, Token, Spark, Row, Stat } from "./ui";
import { Instrument, Ticket, Balance, type Order } from "./Trade";
import { Testnet } from "./Testnet";
import "./styles.css";
const client = new QueryClient();
function MarketList({ d, go }: { d: Desk; go: (m: Market) => void }) {
  const [query, search] = useState("");
  const list = d.markets.filter((m) =>
    m.name.toLowerCase().includes(query.toLowerCase().trim()),
  );
  return (
    <div className="marketList">
      <div className="search">
        <Search size={17} />
        <input
          aria-label="Search protocols"
          placeholder="Search protocols"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {list.length ? (
        list.map((m) => (
          <button key={m.id} onClick={() => go(m)}>
            <Token id={m.id} size={32} />
            <span>
              {m.name} TVL
              <small>
                {m.mode === "demo"
                  ? "Demo · 24h"
                  : m.mode === "scenario"
                    ? "Simulation · session"
                    : "Snapshot · session"}
              </small>
            </span>
            <Spark m={m} />
            <b>{tvl(m.mark)}</b>
            <Delta m={m} />
            <ArrowUpRight size={16} />
          </button>
        ))
      ) : (
        <div className="empty">No matching protocols.</div>
      )}
    </div>
  );
}
function Book({
  d,
  act,
  busy,
  history,
  tab,
}: {
  d: Desk;
  act: Act;
  busy: boolean;
  history: boolean;
  tab: (v: boolean) => void;
}) {
  const [selected, choose] = useState("");
  const trade = d.positions.find((p) => p.id === selected);
  const rows: Array<Desk["history"][number] | Desk["positions"][number]> =
    history ? d.history : d.positions;
  const find = (id: string) => d.markets.find((m) => m.id === id)!;
  return (
    <section className="panel book" id="positions">
      <div className="tabs">
        <button aria-pressed={!history} onClick={() => tab(false)}>
          Positions <span>{d.positions.length}</span>
        </button>
        <button aria-pressed={history} onClick={() => tab(true)}>
          Trade history
        </button>
      </div>
      {!rows.length ? (
        <div className="empty">
          {history
            ? "Closed trades will appear here."
            : "No open positions. Choose a market to start."}
        </div>
      ) : (
        <table aria-label={history ? "Closed trades" : "Open positions"}>
          <thead>
            <tr>
              {[
                "Market",
                "Side",
                "Size",
                "Entry TVL",
                history ? "Exit TVL" : "Mark TVL",
                "P&L",
                history ? "Result" : "Action",
              ].map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const m = find(p.market);
              return (
                <tr key={p.id}>
                  <td>
                    <Link to={"/trade/" + m.id}>
                      <Token id={m.id} size={23} />
                      <span>
                        {m.name}
                        <small>
                          {"closed" in p
                            ? new Date(p.closed).toLocaleString("en-GB", {
                                month: "short",
                                day: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : p.mode === "demo"
                              ? "TVL-PERP"
                              : p.mode === "scenario"
                                ? "SIMULATED"
                                : "SNAPSHOT"}
                        </small>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <span className={"tag " + p.side}>
                      {p.side} {p.leverage}×
                    </span>
                  </td>
                  <td data-label="Size">{usd(p.margin * p.leverage)}</td>
                  <td data-label="Entry">{tvl(p.entry)}</td>
                  <td data-label={history ? "Exit" : "Mark"}>
                    {tvl("exit" in p ? p.exit : m.mark)}
                  </td>
                  <td data-label="P&L" className={color(p.pnl)}>
                    {signed(p.pnl)}
                    <small>{percent((p.pnl / p.margin) * 100)}</small>
                  </td>
                  <td>
                    {"reason" in p ? (
                      p.reason
                    ) : (
                      <button
                        className="outlineBtn"
                        disabled={busy}
                        onClick={() => choose(p.id)}
                      >
                        Close
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {trade && (
        <Modal title="Close position" close={() => choose("")}>
          <p>
            Close your {trade.leverage}× {trade.side} on{" "}
            {find(trade.market).name} TVL at the displayed mark?
          </p>
          <Row name="Entry → mark">
            {tvl(trade.entry)} → {tvl(find(trade.market).mark)}
          </Row>
          <Row name="Margin">{usd(trade.margin)}</Row>
          <Row name="Realized P&L">
            <span className={color(trade.pnl)}>{signed(trade.pnl)}</span>
          </Row>
          <Row name="Returned to wallet">{usd(trade.margin + trade.pnl)}</Row>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              act(
                "/close",
                { id: selected },
                `Position closed · ${signed(trade.pnl)} realized`,
                () => {
                  choose("");
                  tab(true);
                },
              )
            }
          >
            Confirm close
          </button>
        </Modal>
      )}
    </section>
  );
}
function App() {
  const {
    data: d,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["desk"],
    queryFn: load,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const nav = useNavigate(),
    path = useLocation().pathname;
  const [modal, dialog] = useState(""),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [problem, fail] = useState(""),
    [history, tab] = useState(false),
    [move, setMove] = useState("5"),
    [order, stage] = useState<Order>();
  const timer = useRef<number>(0);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  if (isError || !d)
    return (
      <div className="empty h-screen">
        <img width="52" src="./tide.svg" alt="Tide" />
        {isError ? (
          <>
            <p>
              Unable to load the demo wallet. Check that the API is running.
            </p>
            <button className="outlineBtn" onClick={() => refetch()}>
              Retry
            </button>
          </>
        ) : (
          "Loading desk…"
        )}
      </div>
    );
  const m =
    d.markets.find((item) => path === "/trade/" + item.id) || d.markets[0];
  const portfolio = path === "/portfolio",
    markets = path === "/markets",
    trade = !portfolio && !markets;
  const go = (item: Market) => {
    dialog("");
    nav("/trade/" + item.id);
  };
  const act: Act = async (route, data, message, done) => {
    if (busy) return;
    wait(true);
    tell("");
    fail("");
    try {
      const next = await send(route, { ...data, revision: d.revision });
      client.setQueryData(["desk"], next);
      done?.();
      const count = next.history.length - d.history.length;
      tell(
        count > 0 && route !== "/close"
          ? `${message} · ${count} liquidated`
          : message,
      );
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => tell(""), 4200);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Request failed");
      void refetch();
    } finally {
      wait(false);
    }
  };
  const { equity, margin, unrealized, realized } = account(d);
  const book = <Book d={d} act={act} busy={busy} history={history} tab={tab} />;
  const stellar = (o?: Order) => {
    stage(o);
    dialog("Stellar Testnet");
  };
  return (
    <>
      <header>
        <div className="wrap mast">
          <Link to="/trade" className="logo">
            <img width="37" alt="" src="./tide.svg" />
            Tide
          </Link>
          <nav>
            <NavLink className={trade ? "active" : ""} to={"/trade/" + m.id}>
              <ChartNoAxesCombined />
              Trade
            </NavLink>
            <NavLink to="/markets">
              <Layers />
              Markets
            </NavLink>
            <NavLink to="/portfolio">
              <BriefcaseBusiness />
              Portfolio
            </NavLink>
          </nav>
          <div className="actions">
            <button className="network" onClick={() => stellar()}>
              <Orbit size={17} />
              {import.meta.env.VITE_CONTRACT_ID
                ? "Stellar Testnet"
                : "Stellar · Local"}
            </button>
            <button
              className="icon"
              aria-label="How to trade"
              title="How to trade"
              onClick={() => dialog("How to trade")}
            >
              <CircleHelp size={19} />
            </button>
            <button className="wallet" onClick={() => dialog("Demo wallet")}>
              <Wallet size={17} />
              Demo wallet
              <ChevronDown size={14} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {trade ? (
          <>
            <div className="ticker">
              {d.markets.map((item) => (
                <button
                  key={item.id}
                  aria-pressed={item.id === m.id}
                  onClick={() => go(item)}
                >
                  <Token id={item.id} size={26} />
                  <span>
                    {item.name}
                    <small>
                      {tvl(item.mark)} <Delta m={item} />
                    </small>
                  </span>
                  <Spark m={item} />
                </button>
              ))}
            </div>
            <div className="desk">
              <Instrument
                move={move}
                setMove={setMove}
                key={m.id}
                m={m}
                d={d}
                busy={busy}
                act={act}
                choose={() => dialog("Choose market")}
              />
              <aside>
                <Ticket
                  move={move}
                  key={m.id}
                  m={m}
                  d={d}
                  act={act}
                  opened={() => {
                    tab(false);
                    if (window.innerWidth < 900)
                      setTimeout(
                        () =>
                          document
                            .getElementById("positions")
                            ?.scrollIntoView({ behavior: "smooth" }),
                        50,
                      );
                  }}
                  busy={busy}
                  guide={() => dialog("How to trade")}
                  stellar={stellar}
                />
                <Balance d={d} />
              </aside>
              {book}
            </div>
          </>
        ) : markets ? (
          <section className="panel page">
            <h1>TVL markets</h1>
            <MarketList d={d} go={go} />
          </section>
        ) : (
          <div className="page">
            <h1>Portfolio</h1>
            <div className="portfolio panel">
              <Stat name="Equity">{usd(equity)}</Stat>
              <Stat name="Available">{usd(d.available)}</Stat>
              <Stat name="Margin in use">{usd(margin)}</Stat>
              <Stat name="Unrealized P&L">
                <span className={color(unrealized)}>{signed(unrealized)}</span>
              </Stat>
              <Stat name="Realized P&L">
                <span className={color(realized)}>{signed(realized)}</span>
              </Stat>
            </div>
            {book}
          </div>
        )}
        <footer>
          <span>
            <i />
            Local Soroban WASM · Paper trading
          </span>
          <button onClick={() => dialog("How to trade")}>
            How TVL perps work <ArrowRight size={14} />
          </button>
        </footer>
      </main>
      {modal && (
        <Modal title={modal} close={() => dialog("")}>
          {modal === "Choose market" ? (
            <MarketList d={d} go={go} />
          ) : modal === "Demo wallet" ? (
            <>
              <p>
                Demo USD only. New wallets start with $10,000 equity before P&L,
                including an Aave short and a Morpho long. This browser holds
                your local session.
              </p>
              <Balance d={d} />
              <button
                className="outlineBtn mt-4 w-full"
                onClick={() => dialog("Start fresh?")}
              >
                New demo wallet
              </button>
            </>
          ) : modal === "Start fresh?" ? (
            <>
              <p>
                You will lose access to the current demo wallet and its trades
                in this browser.
              </p>
              <button className="primary" onClick={reset}>
                Start fresh
              </button>
            </>
          ) : modal === "Stellar Testnet" ? (
            <Testnet m={m} d={d} order={order} />
          ) : (
            <>
              <p>
                Trade the percentage change in a protocol’s total value locked
                (TVL) in USD, not its token price. Positions have no expiry.
              </p>
              <h3>Try Lido</h3>
              <p>
                Open a $100 long at 1×. Under the chart, move TVL up 5%. Your
                gain is $5. A short loses $5 on the same move. Close to realize
                the result.
              </p>
              <h3>Margin & risk</h3>
              <p>
                Exposure = margin × leverage. Long P&L = exposure × (mark ÷
                entry − 1); shorts reverse the sign. Losses stop at your margin.
                The local desk liquidates at zero remaining margin. No fees or
                funding. Wins cap at 1,000× margin.
              </p>
              <h3>Data & chart</h3>
              <p>
                Simulated candles use fictional prices. Bars below show absolute
                TVL movement, not volume. Times are UTC. Choose the feed below
                the chart to fetch DefiLlama snapshots. Market changes are 24h
                for simulation and since first sample for snapshots.
              </p>
              <p>
                TVL is rounded to $100 ticks. P&L truncates toward zero to
                cents. No real assets are involved.
              </p>
            </>
          )}
        </Modal>
      )}
      {problem && (
        <Modal title="Action not completed" close={() => fail("")}>
          <p role="alert">{problem}</p>
          <button className="primary" onClick={() => fail("")}>
            Back to desk
          </button>
        </Modal>
      )}
      {note && (
        <div role="status" className="notice">
          <CheckCircle2 size={18} />
          {note}
          <button aria-label="Dismiss" onClick={() => tell("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <HashRouter>
      <App />
    </HashRouter>
  </QueryClientProvider>,
);
