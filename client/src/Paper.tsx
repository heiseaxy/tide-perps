import type { ReactNode } from "react";
import { contractUrl, explorer } from "./chain";
import deployment from "../../deployment.json";

const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a className="blue" href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
/** Return on margin at 5×, for TVL changes of −30% to +30%. */
function Payoff() {
  const x = (tvl: number) => 50 + ((tvl + 30) / 60) * 420,
    y = (r: number) => 20 + ((150 - r) / 250) * 260;
  return (
    <figure>
      <svg
        viewBox="0 0 490 320"
        role="img"
        aria-label="Return on margin at 5 times leverage. A long gains 5% of margin for each 1% rise in TVL and is liquidated at an 18% fall. A short is the mirror image."
      >
        {[-100, -50, 0, 50, 100, 150].map((r) => (
          <g key={r}>
            <line x1="50" x2="470" y1={y(r)} y2={y(r)} className="grid" />
            <text x="44" y={y(r) + 4} textAnchor="end">
              {r}%
            </text>
          </g>
        ))}
        {[-30, -20, -10, 0, 10, 20, 30].map((t) => (
          <text key={t} x={x(t)} y="300" textAnchor="middle">
            {t > 0 && "+"}
            {t}%
          </text>
        ))}
        <line x1="50" x2="470" y1={y(-90)} y2={y(-90)} className="limit" />
        <text x={x(0)} y={y(-90) - 6} textAnchor="middle">
          Liquidation −90%
        </text>
        {[1, -1].map((s) => (
          <g key={s} className={s > 0 ? "up" : "down"}>
            <line
              x1={x(-18 * s)}
              y1={y(-90)}
              x2={x(30 * s)}
              y2={y(150)}
              stroke="currentColor"
              strokeWidth="2"
            />
            <circle cx={x(-18 * s)} cy={y(-90)} r="4" fill="currentColor" />
          </g>
        ))}
        <text x={x(22)} y={y(122)} textAnchor="end" className="name">
          Long
        </text>
        <text x={x(-22)} y={y(122)} className="name">
          Short
        </text>
      </svg>
      <figcaption>
        Figure 1. Return on margin at 5×, against the change in TVL since entry.
      </figcaption>
    </figure>
  );
}
const sections: [string, ReactNode][] = [
  [
    "Introduction",
    <>
      <p>
        Total value locked (TVL) is the most quoted measure of a DeFi protocol's
        size, yet there is no simple way to trade it. The usual stand-in, the
        protocol's token, mixes the size of the protocol with token supply, fee
        policy and sentiment. A protocol can grow while its token falls.
      </p>
      <p>
        Tide lists TVL itself. A trader takes a long or short position on one
        protocol's TVL, with margin in dollars and leverage up to 5×. Nothing is
        delivered and nothing expires. Shiller proposed perpetual futures in
        1993 for exactly this case: values that people care about but that have
        no market of their own [1].
      </p>
      <p>
        This paper describes the contract deployed on Stellar Testnet: how a
        position is priced and settled, why the pool can always pay, how TVL
        gets on chain, and what remains to be solved before Mainnet.
      </p>
    </>,
  ],
  [
    "The underlying",
    <>
      <p>
        A protocol holds quantities qᵢ of assets with dollar prices pᵢ. Its TVL
        and the change in it are
      </p>
      <pre>
        {"TVL  = Σ qᵢ pᵢ\nΔTVL = Σ pᵢ Δqᵢ  +  Σ (qᵢ + Δqᵢ) Δpᵢ\n"}
        {"         flows          prices"}
      </pre>
      <p>
        Both terms matter. A long gains when deposits arrive, and also when the
        assets already inside rise in price. For Lido, which holds ETH, the
        price term is large. For Ethena, whose assets track the dollar, flows
        dominate. Tide trades the sum, as DefiLlama reports it [2].
      </p>
      <Table
        head={["Market", "Median day", "95th pct.", "Largest", "Days over 10%"]}
        rows={[
          ["Lido", "1.3%", "6.8%", "18.6%", "6"],
          ["Aave", "1.3%", "5.7%", "18.3%", "4"],
          ["Morpho", "1.1%", "4.9%", "9.8%", "0"],
          ["Uniswap", "1.1%", "6.3%", "14.5%", "7"],
          ["Ethena", "0.3%", "2.6%", "12.1%", "1"],
        ]}
      />
      <p className="caption">
        Table 1. Size of daily TVL changes in the first markets, up or down,
        over 364 days to 22 December 2026. Source: DefiLlama daily history.
      </p>
      <p>
        On a typical day TVL moves about 1%, so leverage is needed for a
        meaningful position. The tail sets the ceiling: at 5× a position is
        liquidated by an 18% move against it, which Lido and Aave each exceeded
        on one day in the year.
      </p>
    </>,
  ],
  [
    "Architecture",
    <>
      <ol className="flow">
        <li>
          <b>DefiLlama</b>Publishes TVL per protocol
        </li>
        <li>
          <b>Keeper</b>Checks it, posts marks, liquidates
        </li>
        <li>
          <b>Tide contract</b>Holds balances, positions, pool
        </li>
        <li>
          <b>Trader's wallet</b>Signs every deposit and trade
        </li>
      </ol>
      <p>
        <b>Contract.</b> One Soroban contract, written in Rust, holds every
        trader's balance and positions, the pool, and each market's mark and the
        time it was posted. It has no upgrade function: the rules a trader
        enters under cannot be changed.
      </p>
      <p>
        <b>Markets.</b> The admin lists a protocol by its DefiLlama name, up to
        50 in all. A listed market can be halted, which stops new positions in
        it, but never removed or renamed, so an open position always keeps its
        market.
      </p>
      <p>
        <b>Token.</b> Margin is Tide Test Dollar (tUSD), a SEP-41 token [3] with
        a faucet of $10,000 a day per address.
      </p>
      <p>
        <b>Client.</b> The website reads state and submits transactions directly
        to the network. Tide's server supplies only charts and trade history. It
        never holds a trader's key or money.
      </p>
      <p>
        <b>Units.</b> Money has 7 decimals and moves in whole cents. A mark is
        TVL in units of $100, stored as an integer. The contract uses no
        floating-point arithmetic.
      </p>
    </>,
  ],
  [
    "Positions",
    <>
      <p>
        A position has margin M, leverage L and entry mark E. Its size is S = M
        × L. At mark P, with d = +1 for a long and −1 for a short, its profit is
      </p>
      <pre>
        {"raw = d × S × (P − E) / E − funding\nPnL = min( S, max( −M, raw ) )"}
      </pre>
      <p>
        The result is rounded down to a cent. A loss therefore never exceeds the
        margin. A win never exceeds the size, a limit a long reaches when TVL
        doubles. A short reaches it only if TVL falls to zero.
      </p>
      <Payoff />
      <p>
        <b>Example.</b> $100 of margin at 2× on Aave gives a size of $200. If
        Aave's TVL rises 5%, a long earns $10 and a short loses $10, before
        costs.
      </p>
      <p>
        <b>Orders fill at the next TVL.</b> DefiLlama is public, so a trader
        could see a new value before Tide posts it. An order to open or close
        therefore waits for the first TVL read after it was placed, usually
        within two minutes. Every posted mark carries the time its reading
        began, and the contract compares the two. Anyone may trigger the fill;
        the price is the same whoever does. An order can be cancelled until the
        TVL that fills it has arrived.
      </p>
      <p>
        <b>Order limits.</b> An order to open carries the worst mark its trader
        will accept, set by the site at 1% from the mark on screen. If the next
        mark is worse, the order does not open and its money is returned.
      </p>
      <p>
        <b>Take profit and stop loss.</b> A position can carry two exit marks.
        It closes at the first new mark that reaches one of them. That mark may
        lie beyond the exit, since TVL moves in jumps.
      </p>
      <p>
        <b>Fees.</b> 0.05% of the size to open and again to close, rounded up to
        a cent and paid to the pool. A liquidated position pays no closing fee.
      </p>
      <p>
        <b>Funding.</b> On an order-book perpetual, funding pulls the traded
        price toward the index. Tide has no separate traded price, so funding
        does another job: it charges the side that leaves the pool exposed. With
        O₊ and O₋ the open interest of longs and shorts and G the market's gap
        limit from section 5, a long pays per hour and unit of size
      </p>
      <pre>{"f = 0.02% × (O₊ − O₋) / G"}</pre>
      <p>
        and a short receives the same rate; when shorts are the larger side the
        sign turns. The smaller side cannot absorb all that the larger pays, and
        the rest goes to the pool, which carries the difference. Funding runs by
        the second and settles when the position closes. It stops while a market
        has no usable mark.
      </p>
    </>,
  ],
  [
    "Solvency",
    <>
      <p>
        The pool is the counterparty to every trade. Let B be its money and R
        the amount reserved for open positions. The contract maintains
      </p>
      <pre>{"R = Σ S over open positions\nB ≥ R"}</pre>
      <p>Each action that changes B or R preserves the second line:</p>
      <ul>
        <li>
          <b>Open</b> adds S to R and is refused unless B − R ≥ S.
        </li>
        <li>
          <b>Close and liquidate</b> subtract the PnL from B and S from R. As
          PnL ≤ S, B falls by no more than R does.
        </li>
        <li>
          <b>Admin withdrawal</b> is refused above B − R.
        </li>
        <li>
          <b>Funding the pool</b> only raises B.
        </li>
      </ul>
      <p>
        So every open position can be paid its largest possible win at the same
        moment, whatever TVL does. Winners do not depend on losers being
        liquidated in time, and there is no need for an insurance fund or
        auto-deleveraging. The price of this guarantee is capital: the pool must
        hold a dollar for each dollar of open size.
      </p>
      <p>
        <b>Limits on open interest.</b> In each market the gap between longs and
        shorts may not exceed
      </p>
      <pre>{"G = min( B / 10, TVL / 100 )"}</pre>
      <p>
        and longs and shorts together may not exceed 2G. An order that narrows
        the gap is always within the first limit. The second term protects small
        protocols: moving a protocol's TVL by some percentage takes at least
        sixty times the money that the same move can earn on Tide.
      </p>
      <p>
        Fees and funding do not weaken the guarantee. Fees only add to B, and
        funding is inside the PnL, which stays capped at S.
      </p>
      <p>
        Traders' balances and margin are accounted for outside B. The contract's
        token holdings always cover B plus every balance and every margin.
      </p>
    </>,
  ],
  [
    "The TVL feed",
    <>
      <p>
        The keeper reads every market every 5 minutes. It posts when any has
        changed, and at least every 12 minutes. When an order is waiting it
        reads again as soon as the contract allows. A market that cannot be read
        after four tries is left out of the post: its mark keeps its old time,
        so an old value is never presented as new, and the other markets carry
        on. Two sets of checks stand between a bad reading and a trader.
      </p>
      <Table
        head={["Check", "Rule", "Enforced by"]}
        rows={[
          ["Plausible value", "$1M to $1T", "Keeper"],
          [
            "First value, or a jump above about 5%",
            "Seen in two readings",
            "Keeper",
          ],
          ["Largest step", "5% per update", "Contract"],
          ["Shortest gap", "1 minute", "Contract"],
          ["Longest delay from reading to posting", "2 minutes", "Contract"],
          ["Oldest usable mark", "30 minutes", "Contract"],
          ["Who may post", "The feeder key", "Contract"],
        ]}
      />
      <p className="caption">Table 2. Limits on the feed.</p>
      <p>
        A confirmed large move reaches the contract in steps. While it does, the
        next marks are predictable, so no order fills until a step is smaller
        than the limit. Liquidation continues. A 5× position needs an 18% move
        to be liquidated, so a newly opened one survives at least the first
        three updates.
      </p>
      <p>
        If a market's feed stops for 30 minutes, opening, closing and
        liquidation stop in that market. After 24 hours, traders may close at
        the last posted mark. Withdrawing a free balance works at all times.
      </p>
    </>,
  ],
  [
    "Liquidation",
    <>
      <p>
        A position can be liquidated once it has lost 90% of its margin, that is
        when TVL has moved against it by 0.9 / L. Funding paid brings that point
        closer, funding earned moves it away.
      </p>
      <Table
        head={[
          "Leverage",
          "Move against you",
          "Long, entry $10B",
          "Short, entry $10B",
        ]}
        rows={[1, 2, 3, 4, 5].map((l) => [
          `${l}×`,
          `${+(90 / l).toFixed(1)}%`,
          `$${(10 - 9 / l).toFixed(2)}B`,
          `$${(10 + 9 / l).toFixed(2)}B`,
        ])}
      />
      <p className="caption">Table 3. Liquidation levels by leverage.</p>
      <p>
        Anyone may call the function. The caller receives up to 1% of the margin
        and the trader keeps the rest of what is left. Tide's keeper checks open
        positions about every 30 seconds, but the exchange does not rely on it:
        any other account can do the same job for the same reward.
      </p>
    </>,
  ],
  [
    "Trust and security",
    <>
      <Table
        head={["Party", "Can", "Cannot"]}
        rows={[
          [
            "Trader",
            "Deposit, withdraw, open, close, cancel, set exits",
            "Act for another account",
          ],
          ["Feeder", "Post marks within Table 2", "Move any money directly"],
          [
            "Admin",
            "List and halt markets, pause new trades, replace the feeder, take unreserved pool money",
            "Touch balances or margin, block withdrawals, change the code",
          ],
          [
            "Anyone",
            "Fill waiting orders, liquidate, add to the pool, read all state",
            "—",
          ],
        ]}
      />
      <p className="caption">Table 4. What each party can do.</p>
      <p>
        The admin and feeder are each a single key. The feeder sets prices, so a
        stolen feeder key could walk a mark in steps and profit from the pool or
        force liquidations. The admin can pause trading and replace the feeder.
        Admin control moves only when the new holder accepts it.
      </p>
      <p>
        Twenty-five contract tests cover the trading rules, permissions and feed
        limits. One runs 600 random actions and checks after each that the
        contract's token holdings match its books. The complete journey, from
        wallet connection to withdrawal, has been run on Testnet, as has a
        liquidation by the keeper. The contract has not had an outside audit.
      </p>
    </>,
  ],
  [
    "Limits and next steps",
    <>
      <p>
        <b>One source.</b> TVL comes from one provider through one feeder.
        Several independent feeders, each computing TVL from chain data, would
        remove that dependency.
      </p>
      <p>
        <b>Outside liquidity.</b> The pool issues no shares today. Shares would
        let others supply capital and earn from fees and traders' losses.
      </p>
    </>,
  ],
  [
    "Deployment and references",
    <>
      <p>
        Stellar Testnet. Exchange: <Out to={contractUrl}>{deployment.tide}</Out>
        . tUSD:{" "}
        <Out to={explorer + "contract/" + deployment.token}>
          {deployment.token}
        </Out>
        .
      </p>
      <Table
        head={["Parameter", "Value"]}
        rows={[
          ["First markets", "Lido, Aave, Morpho, Uniswap, Ethena"],
          ["Most markets", "50"],
          ["Margin per position", "$1 to $10,000"],
          ["Leverage", "1× to 5×, whole numbers"],
          ["Open positions per account", "10"],
          ["Liquidation", "90% of margin lost"],
          ["Liquidator's reward", "Up to 1% of margin"],
          ["Trading fee", "0.05% of size to open, 0.05% to close"],
          ["Funding", "Up to 0.02% of size an hour"],
          ["Long/short gap per market", "10% of the pool or 1% of TVL"],
          ["Open interest per market", "Twice the gap limit"],
        ]}
      />
      <p className="caption">Table 5. Contract parameters.</p>
      <p>
        [1] R. J. Shiller, “Measuring Asset Values for Cash Settlement in
        Derivative Markets: Hedonic Repeated Measures Indices and Perpetual
        Futures”, <i>Journal of Finance</i> 48(3), 1993.
      </p>
      <p>
        [2] DefiLlama, <Out to="https://docs.llama.fi/">documentation</Out>.
      </p>
      <p>
        [3] Stellar,{" "}
        <Out to="https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0041.md">
          SEP-41: Soroban Token Interface
        </Out>
        .
      </p>
    </>,
  ],
];
export const Paper = () => (
  <article className="wrap doc">
    <header>
      <h1 className="display">Perpetuals on total value locked</h1>
      <p>Tide technical paper · Version 2 · December 2026</p>
    </header>
    <nav aria-label="Contents">
      {sections.map(([title], i) => (
        <button
          key={title}
          onClick={() =>
            document
              .getElementById("s" + i)!
              .scrollIntoView({ behavior: "smooth" })
          }
        >
          {i + 1}. {title}
        </button>
      ))}
    </nav>
    <div>
      <p className="abstract">
        Tide is an exchange for perpetual positions on a DeFi protocol's total
        value locked, built on Stellar. Traders go long or short with up to 5×
        leverage against a shared pool. Before a position opens, the pool sets
        aside the most it could win, so every winner can be paid without an
        insurance fund. TVL is posted on chain by a feeder whose updates the
        contract limits in size and frequency.
      </p>
      {sections.map(([title, body], i) => (
        <section key={title} id={"s" + i}>
          <h2 className="display">
            {i + 1}. {title}
          </h2>
          {body}
        </section>
      ))}
    </div>
  </article>
);
