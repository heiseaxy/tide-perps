import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { clock, percent, stats, tvl, type Desk } from "./lib";
import { Delta, Spark, Token } from "./ui";
import desert from "./art/desert.webp";
import desertTall from "./art/desert-tall.webp";
import highTide from "./art/high-tide.webp";
import lowTide from "./art/low-tide.webp";
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Letters settle into place once, like an old terminal. Screen readers get the plain text. */
function Scramble({ text }: { text: string }) {
  const [shown, show] = useState(text);
  useEffect(() => {
    if (still()) return;
    const began = performance.now(),
      signs = "ABCDEFGHKLMNPRSTUVXYZ0123456789#%";
    const timer = setInterval(() => {
      const done = ((performance.now() - began) / 900) * text.length;
      show(
        [...text]
          .map((c, i) =>
            i < done || c === " "
              ? c
              : signs[Math.floor(Math.random() * signs.length)],
          )
          .join(""),
      );
      if (done >= text.length) clearInterval(timer);
    }, 45);
    return () => {
      clearInterval(timer);
      show(text);
    };
  }, [text]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </>
  );
}
/** Every listed protocol added up, day by day, drawn as a body of water. */
function Water({ d }: { d: Desk }) {
  const box = useRef<HTMLDivElement>(null),
    [w, resize] = useState(1200);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => resize(e.contentRect.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  // Each day adds up every protocol's latest value; before its launch a protocol holds nothing.
  const latest = new Map<string, number>(),
    byDay = new Map<number, number>();
  const all = d.markets
    .filter((m) => m.bars.length > 1)
    .flatMap((m) => m.bars.map((b) => ({ id: m.id, ...b })))
    .sort((a, b) => a.time - b.time);
  for (const b of all) {
    latest.set(b.id, b.c);
    byDay.set(
      Math.floor(b.time / 86400000),
      [...latest.values()].reduce((x, y) => x + y, 0),
    );
  }
  const days = [...byDay].map(([day, v]) => ({ time: day * 86400000, v }));
  if (days.length < 30) return null;
  const h = w < 600 ? 300 : 420,
    top = 70,
    now = days.at(-1)!,
    high = days.reduce((a, b) => (b.v > a.v ? b : a)),
    low = days.reduce((a, b) => (b.v < a.v ? b : a));
  const x = (i: number) => (i / (days.length - 1)) * w,
    y = (v: number) => h - (v / high.v) * (h - top);
  const line = days.map((p, i) => `${x(i)},${y(p.v)}`).join(" ");
  const date = (t: number) =>
    new Date(t).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const change = (now.v / days[0].v - 1) * 100;
  const point = (p: typeof now, name: string, below = false) => {
    const px = x(days.indexOf(p)),
      end = px > w * 0.7,
      tx = Math.min(w - 12, Math.max(12, px + (end ? -12 : 12)));
    return (
      <g>
        <circle cx={px} cy={y(p.v)} r="5" className="buoy" />
        <text
          x={tx}
          y={y(p.v) + (below ? 30 : -30)}
          textAnchor={end ? "end" : "start"}
        >
          {name} {tvl(p.v)}
          <tspan x={tx} dy="16" className="dim">
            {date(p.time)}
          </tspan>
        </text>
      </g>
    );
  };
  return (
    <section className="water">
      <div className="wrap">
        <h2 className="display">{tvl(now.v)} in the water</h2>
        <p>
          That is the money inside the protocols on Tide today,{" "}
          {percent(change)} since {date(days[0].time)}.
        </p>
      </div>
      <div ref={box}>
        <svg
          width="100%"
          height={h}
          role="img"
          aria-label={`Total TVL of the protocols on Tide: ${tvl(days[0].v)} on ${date(days[0].time)}, ${tvl(now.v)} now, highest ${tvl(high.v)}, lowest ${tvl(low.v)}`}
        >
          <defs>
            <linearGradient id="deep" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#3f9c94" />
              <stop offset=".55" stopColor="#14504f" />
              <stop offset="1" stopColor="#070707" />
            </linearGradient>
          </defs>
          <polygon points={`0,${h} ${line} ${w},${h}`} fill="url(#deep)" />
          {[14, 34, 62].map((o, i) => (
            <polyline
              key={o}
              points={days
                .map(
                  (p, j) => `${x(j)},${y(p.v) + o + Math.sin(j / 5 + i) * 3}`,
                )
                .join(" ")}
              className="swell"
              opacity={0.34 - i * 0.1}
            />
          ))}
          <polyline points={line} className="crest" />
          {point(high, "High")}
          {point(low, "Low", true)}
        </svg>
      </div>
    </section>
  );
}
const sides = [
  {
    name: "High tide",
    side: "Long",
    art: highTide,
    alt: "The canyon with the water high against the rock",
  },
  {
    name: "Low tide",
    side: "Short",
    art: lowTide,
    alt: "The same canyon with the water drawn back to a stream",
  },
];
export function Home({ d, marksAt }: { d?: Desk; marksAt?: number }) {
  const movers = d?.markets
    .toSorted((a, b) => Math.abs(stats(b).delta) - Math.abs(stats(a).delta))
    .slice(0, 3);
  return (
    <div className="home">
      <section className="hero">
        <picture>
          <source media="(max-aspect-ratio: 4/5)" srcSet={desertTall} />
          <img
            src={desert}
            alt="A desert canyon at dusk with a river running through it, disc-shaped towers standing in the water"
            fetchPriority="high"
          />
        </picture>
        <div className="wrap">
          <div className="pitch">
            <h1 className="display">
              <Scramble text="Trade" />
              <br />
              <Scramble text="the tide" />
            </h1>
            <p>
              Go long or short on the total value locked in DeFi protocols, up
              to 5×.
            </p>
            <div className="calls">
              <Link className="primary" to="/trade">
                Open the desk <ArrowRight size={18} />
              </Link>
              <Link className="ghost" to="/markets">
                See the markets
              </Link>
            </div>
          </div>
          {d && (
            <div className="readout">
              <header>
                <span>Biggest moves today</span>
                <span>{clock(marksAt!)}</span>
              </header>
              {movers!.map((m) => (
                <Link key={m.id} to={"/trade/" + m.id}>
                  <span>{m.name}</span>
                  <b>{tvl(m.mark)}</b>
                  <Delta m={m} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
      {d && <Water d={d} />}
      <section className="wrap tides">
        {sides.map((s) => (
          <article key={s.side}>
            <div className="frame">
              <img src={s.art} alt={s.alt} loading="lazy" />
            </div>
            <div>
              <h2 className="display">{s.name}</h2>
              <h3 className={s.side.toLowerCase()}>{s.side}</h3>
            </div>
          </article>
        ))}
      </section>
      {d && (
        <section className="wrap shore">
          <h2 className="display">Every protocol has a tide</h2>
          <p>These are the first markets. More protocols are on the way.</p>
          <div>
            {d.markets.slice(0, 8).map((m) => (
              <Link key={m.id} to={"/trade/" + m.id}>
                <Token id={m.id} size={34} />
                <strong className="display">{m.name}</strong>
                <Spark m={m} />
                <b>{tvl(m.mark)}</b>
                <Delta m={m} />
                <ArrowUpRight size={18} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
