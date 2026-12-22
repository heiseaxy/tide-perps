import { createRoot } from "react-dom/client";
import { useState, useRef, useEffect } from "react";
import { Funds } from "./Funds";
import { Admin } from "./Admin";
import {
  activate,
  contractUrl,
  explorer,
  loadLive,
  readable,
  trade as sendTrade,
} from "./chain";
import { connectWallet, disconnectWallet, restore } from "./wallet";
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
} from "lucide-react";
import {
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
import { Horizon, Instrument, Ticket, Balance, type Net } from "./Trade";
import { Home } from "./Home";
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
              <small>Today (UTC)</small>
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
const Brand = () => (
  <Link to="/" className="logo display">
    <img width="38" alt="" src="./tide.svg" />
    Tide
  </Link>
);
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
                            : `#${p.id}`}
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
                      p.tx ? (
                        <a
                          className="blue"
                          href={explorer + "tx/" + p.tx}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {p.reason}
                        </a>
                      ) : (
                        p.reason
                      )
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
            {busy ? "Confirm in your wallet…" : "Confirm close"}
          </button>
        </Modal>
      )}
    </section>
  );
}
function App() {
  // undefined until the last visit's wallet has been looked up
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    void restore().then(setAddress);
  }, []);
  const chain = useQuery({
    queryKey: ["live", address],
    queryFn: () => loadLive(address!),
    enabled: address !== undefined,
    retry: 1,
    refetchInterval: 20000,
  });
  const d = chain.data?.desk;
  const nav = useNavigate(),
    path = useLocation().pathname;
  const [modal, dialog] = useState(""),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [problem, fail] = useState(""),
    [history, tab] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  if (path === "/")
    return (
      <>
        <header className="site">
          <div className="wrap mast">
            <Brand />
            <nav>
              <NavLink to="/markets">Markets</NavLink>
              <NavLink to="/portfolio">Portfolio</NavLink>
            </nav>
            <div className="actions">
              <Link className="wallet" to="/trade">
                Open the desk
              </Link>
            </div>
          </div>
        </header>
        <main>
          <Home d={d} marksAt={chain.data?.marksAt} />
        </main>
        <footer className="wrap">
          <span>
            <i />
            Stellar Testnet · No real funds
          </span>
          <span>TVL from DefiLlama</span>
        </footer>
      </>
    );
  if (!d || !chain.data)
    return (
      <div className="empty h-screen">
        <img width="52" src="./tide.svg" alt="Tide" />
        {chain.isError ? (
          <>
            <p>{readable(chain.error)}</p>
            <button className="outlineBtn" onClick={() => chain.refetch()}>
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
  const say = (message: string) => {
    tell(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tell(""), 4200);
  };
  const run = async (job: () => Promise<unknown>, message: string) => {
    if (busy) return;
    wait(true);
    fail("");
    try {
      await job();
      await chain.refetch();
      if (message) say(message);
    } catch (e) {
      fail(readable(e));
    } finally {
      wait(false);
    }
  };
  const open = (address: string) =>
    run(() => activate(address), "Account activated with test XLM");
  const connect = async () => {
    let next = "";
    try {
      next = await connectWallet();
    } catch (e) {
      // Closing the wallet list is not an error worth a dialog.
      if (!/^Cancelled/.test(readable(e))) fail(readable(e));
      return;
    }
    setAddress(next);
    dialog("Your funds");
  };
  const fund = () => (address ? dialog("Your funds") : void connect());
  const net: Net = {
    connected: !!address,
    stale: chain.data.stale || chain.data.paused,
    marksAt: chain.data.marksAt,
    contractUrl,
    fund,
  };
  const act: Act = async (route, data, message, done) => {
    if (busy) return;
    wait(true);
    tell("");
    fail("");
    try {
      const { result } = await sendTrade(address!, d, route, data);
      await chain.refetch();
      done?.();
      say(
        route === "/close"
          ? `Position closed · ${signed(Number(result) / 100000)} realized`
          : message,
      );
      // The trade's history row can arrive a moment after the trade itself.
      window.setTimeout(() => void chain.refetch(), 3500);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Request failed");
      void chain.refetch();
    } finally {
      wait(false);
    }
  };
  const { equity, margin, unrealized, realized } = account(d);
  const book = <Book d={d} act={act} busy={busy} history={history} tab={tab} />;
  return (
    <>
      <header className="site">
        <div className="wrap mast">
          <Brand />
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
            <button
              className="icon"
              aria-label="How to trade"
              title="How to trade"
              onClick={() => dialog("How to trade")}
            >
              <CircleHelp size={19} />
            </button>
            <button className="wallet" onClick={fund}>
              <Wallet size={17} />
              {address
                ? address.slice(0, 4) + "…" + address.slice(-4)
                : "Connect wallet"}
              <ChevronDown size={14} />
            </button>
          </div>
        </div>
      </header>
      <div className="backdrop" aria-hidden="true" />
      <main className="wrap">
        {trade ? (
          <>
            <Horizon m={m} choose={() => dialog("Choose market")} />
            <div className="desk">
              <div className="ticker panel" aria-label="Markets">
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
              <Instrument net={net} key={m.id} m={m} d={d} />
              <aside>
                <Ticket
                  net={net}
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
                />
                <Balance d={d} fund={address ? fund : undefined} />
              </aside>
              {book}
            </div>
          </>
        ) : markets ? (
          <div className="page">
            <h1 className="display">Markets</h1>
            <section className="panel list">
              <MarketList d={d} go={go} />
            </section>
          </div>
        ) : (
          <div className="page">
            <h1 className="display">Portfolio</h1>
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
            {chain.data.notice || "Stellar Testnet · No real funds"}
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
          ) : modal === "Admin" ? (
            <Admin live={chain.data} busy={busy} run={run} />
          ) : modal === "Your funds" ? (
            chain.data.address === address ? (
              <Funds
                live={chain.data}
                busy={busy}
                run={run}
                activate={() => open(address)}
                admin={
                  [chain.data.admin, chain.data.pendingAdmin].includes(address)
                    ? () => dialog("Admin")
                    : undefined
                }
                disconnect={() => {
                  dialog("");
                  void disconnectWallet().then(() => setAddress(""));
                }}
              />
            ) : (
              <p>Loading your account…</p>
            )
          ) : (
            <>
              <p>
                Trade the percentage change in a protocol’s total value locked
                (TVL) in USD, not its token price. Positions have no expiry.
              </p>
              <h3>Start on Testnet</h3>
              <p>
                Connect a Stellar wallet, collect free test dollars and deposit.
                Then each trade is one signature. Your money sits in the
                contract under your address, and only you can withdraw it.
              </p>
              <h3>Example</h3>
              <p>
                A $100 long at 1× gains $5 if TVL rises 5%. A short loses $5 on
                the same move.
              </p>
              <h3>Margin & risk</h3>
              <p>
                Exposure = margin × leverage. Long P&L = exposure × (mark ÷
                entry − 1); shorts reverse the sign. Losses stop at your margin.
                On Testnet a position is liquidated once it has lost 90% of its
                margin; you keep what is left, less up to 1% for the liquidator.
                A win stops at the position size, which the pool sets aside when
                you open. No trading fees or funding.
              </p>
              <h3>Data & chart</h3>
              <p>
                Testnet prices are DefiLlama's TVL, posted to the contract by
                Tide's feeder. Trading stops if they are over 30 minutes old.
                Bars below the chart show how much TVL moved, not volume. Times
                are UTC.
              </p>
              <p>
                TVL is rounded to $100 and P&L to cents. No real assets are
                involved.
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
