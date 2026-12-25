import { createRoot } from "react-dom/client";
import { useState, useRef, useEffect } from "react";
import { Funds } from "./Funds";
import { Admin } from "./Admin";
import {
  activate,
  cancel,
  close as closePosition,
  explorer,
  loadLive,
  readable,
  refusal,
  setExits,
  type Panel,
  type Run,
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
  fee,
  percent,
  type Desk,
  type Market,
} from "./lib";
import { Delta, Modal, Token, Spark, Row, Stat } from "./ui";
import {
  Balance,
  ExitFields,
  exitMarks,
  Horizon,
  Instrument,
  Ticket,
} from "./Trade";
import { Home } from "./Home";
import { Paper } from "./Paper";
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
const Foot = ({
  notice,
  paper = true,
}: {
  notice?: string;
  paper?: boolean;
}) => (
  <footer className="wrap">
    <span>
      <i />
      {notice || "Stellar Testnet"}
    </span>
    <a href="https://x.com/tide_perps" target="_blank" rel="noreferrer">
      X @tide_perps
    </a>
    {paper && (
      <Link to="/paper">
        Technical paper <ArrowRight size={14} />
      </Link>
    )}
  </footer>
);
function Book({
  live,
  busy,
  run,
  history,
  tab,
}: Panel & { history: boolean; tab: (v: boolean) => void }) {
  const d = live.desk;
  const [selected, choose] = useState(""),
    [editing, edit] = useState(""),
    [exits, type] = useState<[string, string]>(["", ""]);
  const trade = d.positions.find((p) => p.id === selected),
    edited = d.positions.find((p) => p.id === editing);
  const rows: Array<Desk["history"][number] | Desk["positions"][number]> =
    history ? d.history : d.positions;
  const find = (id: string) => d.markets.find((m) => m.id === id)!;
  const back = (id: string, message: string) => (
    <button
      className="outlineBtn"
      disabled={busy}
      onClick={() => run(() => cancel(live.address, id), message)}
    >
      Cancel
    </button>
  );
  const marks =
    edited && exitMarks(edited.entry, edited.side === "long", exits);
  return (
    <section className="panel book" id="positions">
      <div className="tabs">
        <button aria-pressed={!history} onClick={() => tab(false)}>
          Positions <span>{d.positions.length + d.orders.length}</span>
        </button>
        <button aria-pressed={history} onClick={() => tab(true)}>
          Trade history
        </button>
      </div>
      {!rows.length && (history || !d.orders.length) ? (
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
            {!history &&
              d.orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to={"/trade/" + o.market}>
                      <Token id={o.market} size={23} />
                      <span>
                        {find(o.market).name}
                        <small>#{o.id}</small>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <span className={"tag " + o.side}>
                      {o.side} {o.leverage}×
                    </span>
                  </td>
                  <td data-label="Size">{usd(o.margin * o.leverage)}</td>
                  <td colSpan={3} className="pending">
                    Opens at the next TVL
                  </td>
                  <td>{back(o.id, "Order cancelled")}</td>
                </tr>
              ))}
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
                  <td data-label="Entry">{p.entry ? tvl(p.entry) : "—"}</td>
                  <td data-label={history ? "Exit" : "Mark"}>
                    {tvl("exit" in p ? p.exit : m.mark)}
                  </td>
                  <td data-label="P&L" className={color(p.pnl)}>
                    {signed(p.pnl)}
                    <small>{percent((p.pnl / p.margin) * 100)}</small>
                  </td>
                  <td>
                    {"reason" in p ? (
                      <a
                        className="blue"
                        href={explorer + "tx/" + p.tx}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {p.reason}
                        {!!p.code && <small>{refusal(p.code)}</small>}
                      </a>
                    ) : "closing" in p && p.closing ? (
                      <span className="actions">
                        <small>Closes at the next TVL</small>
                        {back(p.id, "The position stays open")}
                      </span>
                    ) : (
                      <span className="actions">
                        <button
                          className="outlineBtn"
                          disabled={busy}
                          onClick={() => {
                            const move = (level: number) =>
                              level
                                ? String(
                                    +(
                                      Math.abs(level / p.entry - 1) * 100
                                    ).toFixed(3),
                                  )
                                : "";
                            if ("take" in p) type([move(p.take), move(p.stop)]);
                            edit(p.id);
                          }}
                        >
                          TP/SL
                        </button>
                        <button
                          className="outlineBtn"
                          disabled={busy}
                          onClick={() => choose(p.id)}
                        >
                          Close
                        </button>
                      </span>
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
            {find(trade.market).name} TVL? It closes at the next TVL, usually
            within two minutes.
          </p>
          <Row name="Entry → mark">
            {tvl(trade.entry)} → {tvl(find(trade.market).mark)}
          </Row>
          <Row name="Margin">{usd(trade.margin)}</Row>
          <Row name="P&L now">
            <span className={color(trade.pnl)}>{signed(trade.pnl)}</span>
          </Row>
          <Row name="Of that, funding">
            {signed(-Math.round(trade.funding))}
          </Row>
          <Row name="Fee to close">
            {usd(fee(trade.margin * trade.leverage))}
          </Row>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(
                () => closePosition(live.address, trade.id),
                "Closing at the next TVL",
                () => choose(""),
              )
            }
          >
            {busy ? "Confirm in your wallet…" : "Confirm close"}
          </button>
        </Modal>
      )}
      {edited && (
        <Modal title="Take profit / stop loss" close={() => edit("")}>
          <p>
            Closes your {edited.leverage}× {edited.side} on{" "}
            {find(edited.market).name} at the TVL that reaches either level.
            Moves count from your entry.
          </p>
          <Row name="Entry TVL">{tvl(edited.entry)}</Row>
          <Row name="Take profit now">
            {edited.take ? tvl(edited.take) : "None"}
          </Row>
          <Row name="Stop loss now">
            {edited.stop ? tvl(edited.stop) : "None"}
          </Row>
          <ExitFields
            mark={edited.entry}
            long={edited.side === "long"}
            text={exits}
            set={type}
          />
          <button
            className="primary mt-4"
            disabled={busy || !marks}
            onClick={() =>
              run(
                () => setExits(live.address, edited.id, marks!),
                marks!.take || marks!.stop ? "Exits saved" : "Exits removed",
                () => edit(""),
              )
            }
          >
            {busy
              ? "Confirm in your wallet…"
              : exits.some((t) => t.trim())
                ? "Save"
                : "Remove both"}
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
    // Someone waiting for a fill sees it sooner.
    refetchInterval: ({ state: { data } }) =>
      data?.desk.orders.length || data?.desk.positions.some((p) => p.closing)
        ? 8000
        : 20000,
  });
  const live = chain.data,
    d = live?.desk;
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
  if (path === "/" || path === "/paper")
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
        {path === "/paper" && <div className="backdrop" aria-hidden="true" />}
        <main>
          {path === "/" ? <Home d={d} marksAt={live?.marksAt} /> : <Paper />}
        </main>
        <Foot paper={path === "/"} />
      </>
    );
  if (!live || !d)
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
  const run: Run = async (job, message, done) => {
    if (busy) return;
    wait(true);
    tell("");
    fail("");
    try {
      const result = await job();
      await chain.refetch();
      done?.();
      say(typeof message === "string" ? message : message(result));
      // A trade's history row can arrive a moment after the trade itself.
      window.setTimeout(() => void chain.refetch(), 3500);
    } catch (e) {
      fail(readable(e));
      void chain.refetch();
    } finally {
      wait(false);
    }
  };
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
  const { equity, margin, unrealized, realized } = account(d);
  const panel = { live, busy, run };
  const book = <Book {...panel} history={history} tab={tab} />;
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
              <Instrument key={m.id} m={m} live={live} />
              <aside>
                <Ticket
                  {...panel}
                  key={m.id}
                  m={m}
                  fund={fund}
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
            <p>More protocols are on the way.</p>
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
      </main>
      <Foot notice={live.notice} />
      {modal && (
        <Modal title={modal} close={() => dialog("")}>
          {modal === "Choose market" ? (
            <MarketList d={d} go={go} />
          ) : modal === "Admin" ? (
            <Admin {...panel} />
          ) : modal === "Your funds" ? (
            <Funds
              {...panel}
              activate={() =>
                run(
                  () => activate(live.address),
                  "Account activated with test XLM",
                )
              }
              admin={
                [live.admin, live.pendingAdmin].includes(live.address)
                  ? () => dialog("Admin")
                  : undefined
              }
              disconnect={() => {
                dialog("");
                void disconnectWallet().then(() => setAddress(""));
              }}
            />
          ) : (
            <>
              <p>
                Trade the percentage change in a protocol’s total value locked
                (TVL) in USD, not its token price. Positions have no expiry.
              </p>
              <h3>Get started</h3>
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
                A position is liquidated once it has lost 90% of its margin; you
                keep what is left, less up to 1% for the liquidator. A win stops
                at the position size, which the pool sets aside when you open.
              </p>
              <h3>Orders</h3>
              <p>
                Orders open and close at the next TVL read after you place them,
                usually within two minutes, so nobody trades at a number that is
                already out of date. If TVL moves more than 1% against an order
                first, it does not open and your money comes back. A take profit
                or stop loss closes the position at the TVL that reaches it.
              </p>
              <h3>Costs</h3>
              <p>
                0.05% of the position size to open and again to close. Funding
                runs while a position is open: the side with more money on it
                pays, up to 0.02% of size an hour, and the other side earns the
                same rate.
              </p>
              <h3>Data & chart</h3>
              <p>
                Prices are DefiLlama's TVL, posted to the contract by Tide's
                feeder. Trading stops if they are over 30 minutes old. Bars
                below the chart show how much TVL moved, not volume. Times are
                UTC.
              </p>
              <p>TVL is rounded to $100 and P&L to cents.</p>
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
