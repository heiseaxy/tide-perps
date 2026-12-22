import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { SymbolId, Market } from "./lib";
import { color, percent, stats } from "./lib";
// Small original geometric protocol glyphs, no hotlinked assets.
export function Token({ id, size = 28 }: { id: SymbolId; size?: number }) {
  const shapes = {
    lido: (
      <>
        <circle cx="20" cy="20" r="20" fill="#13a8f5" />
        <path
          d="M20 5L12 18L20 23L28 18ZM11.5 20L20 25.4L28.5 20A9.5 9.5 0 1 1 11.5 20"
          fill="white"
        />
        <path d="M20 5V23L28 18Z" fill="#c5f4ff" />
      </>
    ),
    aave: (
      <>
        <circle cx="20" cy="20" r="20" fill="#8f80fa" />
        <path
          d="M8 21a12 12 0 0 1 24 0"
          stroke="white"
          strokeWidth="4"
          fill="none"
        />
        <g fill="white">
          <circle cx="15" cy="24" r="3" />
          <circle cx="25" cy="24" r="3" />
        </g>
      </>
    ),
    morpho: (
      <>
        <circle cx="20" cy="20" r="20" fill="#e8f3ff" />
        <path d="M5 6L18 15V32L5 20ZM35 6L22 15V32L35 20Z" fill="#2963ff" />
        <path d="M5 20L18 26V32ZM35 20L22 26V32Z" fill="#09359e" />
      </>
    ),
    uniswap: (
      <>
        <circle cx="20" cy="20" r="20" fill="#ffe5f3" />
        <path
          fill="#ed2382"
          d="M5 4L19 14Q31 13 32 30L26 26L25 33L14 25L8 26L10 19L15 16ZM14 12L25 8L22 13Z"
        />
        <circle cx="16" cy="20" r="1.5" fill="white" />
      </>
    ),
    ethena: (
      <>
        <circle
          cx="20"
          cy="20"
          r="19"
          fill="#191b23"
          stroke="#928f82"
          strokeWidth="1.5"
        />
        <path
          d="M10 10H29L19 20L29 30H10Z"
          stroke="white"
          fill="none"
          strokeWidth="2.5"
        />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="shrink-0"
    >
      {shapes[id]}
    </svg>
  );
}
export function Spark({ m }: { m: Market }) {
  const values = m.bars.slice(-36).map((b) => b.c),
    lo = Math.min(...values),
    hi = Math.max(...values);
  return (
    <svg
      className={"spark " + color(stats(m).delta)}
      aria-hidden="true"
      viewBox="0 0 80 26"
      fill="none"
    >
      <polyline
        stroke="currentColor"
        strokeWidth="1.65"
        points={values
          .map((v, i) => `${i * 2.25},${23 - (20 * (v - lo)) / (hi - lo || 1)}`)
          .join(" ")}
      />
    </svg>
  );
}
export function Delta({ m }: { m: Market }) {
  const { delta } = stats(m);
  return <span className={color(delta)}>{percent(delta)}</span>;
}
export function Stat({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <div className="stat">
      <span>{name}</span>
      <strong>{children}</strong>
    </div>
  );
}
export function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="row">
      <span>{name}</span>
      <b>{children}</b>
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="flex justify-between items-center">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close dialog" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
