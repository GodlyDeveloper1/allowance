import { useEffect, useRef, useState } from "react";

export function Padlock({ size = 170, shackle = "#FFD84D", body = "#FFFFFF", hole = "#111111", open = false }) {
  return (
    <svg width={size} height={size * 1.12} viewBox="0 0 170 190" aria-hidden="true">
      <path d={open ? "M45 90 V60 a40 40 0 0 1 80 0 V40" : "M45 90 V60 a40 40 0 0 1 80 0 V90"} fill="none" stroke={shackle} strokeWidth="18" strokeLinecap="round" style={{ transition: "d .5s" }} />
      <rect x="15" y="82" width="140" height="104" rx="30" fill={body} />
      <circle cx="85" cy="128" r="16" fill={hole} />
      <rect x="79" y="132" width="12" height="28" rx="6" fill={hole} />
    </svg>
  );
}

export const LockIcon = ({ size = 22, color = "currentColor" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M7 11V8a5 5 0 0 1 10 0v3" /><rect x="4" y="11" width="16" height="10" rx="3" />
  </svg>
);

/** Ring gauge. `value` 0..1, `marker` 0..1 for the ask-me line. Animates when value changes. */
export function Gauge({ value, marker, size = 260, track = "#FFFFFF", bar = "#111111", children }) {
  const r = size * 0.423, c = 2 * Math.PI * r, sw = size * 0.1;
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(Math.min(1, Math.max(0, value)))); return () => cancelAnimationFrame(id); }, [value]);
  const m = marker > 0 && marker < 1 ? marker : null;
  const mx = m != null ? size / 2 + r * Math.sin(2 * Math.PI * m) : 0;
  const my = m != null ? size / 2 - r * Math.cos(2 * Math.PI * m) : 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flex: `0 0 ${size}px` }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${Math.round(value * 100)}% of today's limit used`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={sw} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={bar} strokeWidth={sw} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset 1.6s cubic-bezier(.3,.9,.2,1)" }} />
        {m != null && <circle cx={mx} cy={my} r={size * 0.038} fill="#FFFFFF" stroke="#111111" strokeWidth="4" />}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>{children}</div>
    </div>
  );
}

/** Counts up to a number when it changes. */
export function CountUp({ value, prefix = "", decimals = 2 }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), a = from.current, b = Number(value) || 0;
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - start) / 1100), e = 1 - Math.pow(1 - k, 3);
      setV(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{prefix}{v.toFixed(decimals)}</>;
}

/** Fades and lifts children in as they scroll into view. */
export function Reveal({ children, delay = 0, as: Tag = "div", className = "", style }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return setShown(true);
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} className={`reveal ${shown ? "shown" : ""} ${className}`} style={{ transitionDelay: `${delay}ms`, ...style }}>{children}</Tag>;
}

export function Toast({ msg }) {
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

export const Spinner = () => (
  <svg className="spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" strokeLinecap="round" /></svg>
);
