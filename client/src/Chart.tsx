import { useEffect, useRef, useState } from "react";
import {
  ChartCandlestick,
  ChartLine,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { color, percent, tvl, type Candle, type Market } from "./lib";
function group(bars: Candle[], days: number, daily: boolean) {
  const data = bars.slice(daily ? -days : -days * 24),
    step = daily ? (days === 365 ? 4 : 1) : days === 1 ? 1 : days === 7 ? 2 : 8,
    items: Candle[] = [];
  for (let i = 0; i < data.length; i += step) {
    const block = data.slice(i, i + step);
    items.push({
      ...block[0],
      h: Math.max(...block.map((b) => b.h)),
      l: Math.min(...block.map((b) => b.l)),
      c: block.at(-1)!.c,
    });
  }
  return items;
}
export default function Chart({ m }: { m: Market }) {
  const live = m.mode === "live";
  const [days, range] = useState(live ? 90 : 7),
    [line, style] = useState(false),
    [big, expand] = useState(false),
    [hover, inspect] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null),
    [size, resize] = useState({ w: 800, h: 330 });
  useEffect(() => {
    const ro = new ResizeObserver(([el]) =>
      resize({ w: el.contentRect.width, h: el.contentRect.height }),
    );
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const demo = m.mode === "demo" || live,
    data = demo ? group(m.bars, days, live) : m.bars.slice(-90),
    n = data.length,
    idx = hover === null ? n - 1 : Math.min(n - 1, hover),
    selected = data[idx];
  const { w, h } = size,
    left = 10,
    right = w - 76,
    top = 20,
    base = h - 80,
    dx = (right - left) / n;
  const min = Math.min(...data.map((b) => b.l)),
    max = Math.max(...data.map((b) => b.h));
  const extent = max - min || max * 0.01,
    low = Math.max(0, min - extent * (min === max ? 0.5 : 0.06)),
    high = max + extent * (min === max ? 0.5 : 0.06);
  const x = (i: number) => left + dx * (i + 0.5),
    y = (v: number) => top + ((high - v) / (high - low)) * (base - top),
    dy = y(m.mark);
  const diff = (b: Candle) => Math.abs(b.c - b.o),
    largest = Math.max(1, ...data.map(diff));
  const ticks = Math.min(n, w < 550 ? 4 : 7);
  const grid = Array.from({ length: ticks }, (_, i) =>
    Math.round((i * (n - 1)) / Math.max(1, ticks - 1)),
  );
  const date = (time: number, full = false) =>
    new Date(time).toLocaleString("en-GB", {
      timeZone: "UTC",
      ...(full || (days !== 1 && demo)
        ? { month: "short", day: "numeric" }
        : {}),
      ...(days === 1 || !demo || full
        ? { hour: "2-digit", minute: "2-digit" }
        : {}),
    });
  const format = (v: number) => tvl(v, extent / max < 0.01 ? 4 : 2);
  return (
    <section
      className={"chart " + (big ? "maximized" : "")}
      aria-label="TVL chart"
    >
      <div className="toolbar">
        <h2>TVL chart</h2>
        <div className="flex items-center gap-1">
          {demo &&
            (live ? [30, 90, 365] : [1, 7, 30]).map((d) => (
              <button
                key={d}
                aria-pressed={days === d}
                onClick={() => {
                  inspect(null);
                  range(d);
                }}
              >
                {d === 365 ? "1Y" : d + "D"}
              </button>
            ))}
          <i />
          <button
            aria-label="Candles"
            title="Candles"
            aria-pressed={!line}
            onClick={() => style(false)}
          >
            <ChartCandlestick size={17} />
          </button>
          <button
            aria-label="Line chart"
            title="Line"
            aria-pressed={line}
            onClick={() => style(true)}
          >
            <ChartLine size={17} />
          </button>
          <i />
          <button
            aria-label="Toggle expanded chart"
            onClick={() => expand(!big)}
          >
            {big ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
      <div className="ohlc">
        {hover !== null ? (
          <span>{date(selected.time, true)} UTC</span>
        ) : (
          <span>
            {m.id.toUpperCase()} ·{" "}
            {live
              ? days === 365
                ? "4D"
                : "1D"
              : demo
                ? days === 1
                  ? "1H"
                  : days === 7
                    ? "2H"
                    : "8H"
                : "Samples"}
          </span>
        )}
        {(["o", "h", "l", "c"] as const).map((k) => (
          <span key={k}>
            {k.toUpperCase()}{" "}
            <b className={color(selected.c - selected.o)}>
              {format(selected[k])}
            </b>
          </span>
        ))}
        <strong className={color(selected.c - selected.o)}>
          {percent((selected.c / selected.o - 1) * 100)}
        </strong>
      </div>
      <div ref={box} className="plot">
        {n < 2 ? (
          <div className="empty">
            <strong>
              {m.mode === "scenario" ? "Saved starting TVL" : "First snapshot"}:{" "}
              {format(m.mark)}
            </strong>
            <p>
              {m.mode === "scenario"
                ? "Move TVL below to simulate a change."
                : "Refresh after a minute to add another observation."}
            </p>
          </div>
        ) : (
          <svg
            role="img"
            aria-label={`${m.name} TVL, ${format(min)} to ${format(max)}, current ${format(m.mark)}`}
            width="100%"
            height="100%"
            onPointerMove={(e) =>
              inspect(
                Math.min(
                  n - 1,
                  Math.max(
                    0,
                    Math.floor(
                      (e.clientX -
                        e.currentTarget.getBoundingClientRect().left -
                        left) /
                        dx,
                    ),
                  ),
                ),
              )
            }
            onPointerLeave={() => inspect(null)}
          >
            <defs>
              <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#3261fb" stopOpacity=".17" />
                <stop offset="1" stopColor="#3261fb" stopOpacity="0" />
              </linearGradient>
            </defs>
            {Array.from({ length: 6 }, (_, i) => {
              const val = high - ((high - low) * i) / 5;
              return (
                <g key={i}>
                  <line
                    x1={left}
                    y1={y(val)}
                    x2={right}
                    y2={y(val)}
                    stroke="#ebedf2"
                  />
                  {Math.abs(y(val) - dy) > 16 && (
                    <text x={right + 9} y={y(val) + 4}>
                      {format(val)}
                    </text>
                  )}
                </g>
              );
            })}
            {grid.map((i, j) => (
              <g key={j}>
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={top}
                  y2={h - 28}
                  stroke="#f0f2f6"
                />
                <text
                  x={x(i)}
                  y={h - 8}
                  textAnchor={
                    j === 0 ? "start" : j === grid.length - 1 ? "end" : "middle"
                  }
                >
                  {date(data[i].time)}
                </text>
              </g>
            ))}
            {line && (
              <>
                <polygon
                  points={`${x(0)},${base} ${data.map((b, i) => `${x(i)},${y(b.c)}`).join(" ")} ${x(n - 1)},${base}`}
                  fill="url(#area)"
                />
                <polyline
                  points={data.map((b, i) => `${x(i)},${y(b.c)}`).join(" ")}
                  fill="none"
                  stroke="#2754ed"
                  strokeWidth="2"
                />
              </>
            )}
            {data.map((b, i) => {
              const fill = b.c >= b.o ? "#08a578" : "#f04f66",
                bw = Math.max(1, Math.min(18, dx * 0.7)),
                bar = (diff(b) / largest) * 38 + 1;
              return (
                <g key={i} fill={fill}>
                  {!line && (
                    <>
                      <line
                        x1={x(i)}
                        x2={x(i)}
                        y1={y(b.l)}
                        y2={y(b.h)}
                        stroke={fill}
                        strokeWidth="1.2"
                      />
                      <rect
                        x={x(i) - bw / 2}
                        y={Math.min(y(b.o), y(b.c))}
                        width={bw}
                        height={Math.max(1.3, Math.abs(y(b.o) - y(b.c)))}
                      />
                    </>
                  )}
                  <rect
                    x={x(i) - bw / 2}
                    y={h - 28 - bar}
                    height={bar}
                    width={bw}
                    opacity=".32"
                  />
                </g>
              );
            })}
            <text x={right + 9} y={h - 38}>
              |Δ TVL|
            </text>
            <g
              fill={
                line
                  ? "#2754ed"
                  : data[n - 1].c >= data[n - 1].o
                    ? "#00875f"
                    : "#d33751"
              }
            >
              <line
                x1={left}
                x2={right}
                y1={dy}
                y2={dy}
                stroke={
                  line
                    ? "#2754ed"
                    : data[n - 1].c >= data[n - 1].o
                      ? "#08a578"
                      : "#f04f66"
                }
                strokeDasharray="4 4"
              />
              <rect x={right} y={dy - 11} width={76} height={22} />
              <text
                x={right + 38}
                y={dy + 4}
                textAnchor="middle"
                style={{ fill: "white", fontWeight: 700 }}
              >
                {format(m.mark)}
              </text>
            </g>
            {hover !== null && (
              <g>
                <line
                  x1={x(idx)}
                  x2={x(idx)}
                  y1={top}
                  y2={h - 22}
                  stroke="#57647a"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={x(idx)}
                  cy={y(selected.c)}
                  r="4"
                  fill="#202e49"
                  stroke="white"
                />
              </g>
            )}
          </svg>
        )}
      </div>
    </section>
  );
}
