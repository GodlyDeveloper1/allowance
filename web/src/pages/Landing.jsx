import { useEffect, useRef, useState } from "react";
import { Padlock, Reveal, Gauge, LockIcon } from "../components/bits.jsx";

function useScrollY() {
  const [y, setY] = useState(0);
  useEffect(() => {
    let raf;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setY(scrollY)); };
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);
  return y;
}

/** 0→1 as an element travels through the viewport. */
function useProgress(ref) {
  const y = useScrollY();
  const [p, setP] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setP(Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height))));
  }, [y, ref]);
  return p;
}

// Outer div carries the scroll parallax, inner one the idle float (an animation would override an inline transform).
const Chip = ({ children, style, cls = "w", delay = 0 }) => {
  const { transform, color, ...pos } = style;
  return (
    <div style={{ position: "absolute", transform, ...pos }}>
      <div className={`pill ${cls} float`} style={{ padding: "14px 18px", fontSize: 14, fontWeight: 700, animationDelay: `${delay}s`, color }}>{children}</div>
    </div>
  );
};

export default function Landing() {
  const y = useScrollY();
  const phonesRef = useRef(null);
  const phones = useProgress(phonesRef);
  const [locked, setLocked] = useState(true);
  useEffect(() => { const id = setInterval(() => setLocked((l) => !l), 2600); return () => clearInterval(id); }, []);

  return (
    <div style={{ padding: 24 }}>
      {/* HERO */}
      <section className="tile y" style={{ padding: "28px clamp(24px, 5vw, 64px) 0", minHeight: "min(940px, calc(100vh - 48px))", display: "flex", flexDirection: "column" }}>
        <nav className="between in">
          <a href="/" className="row" style={{ textDecoration: "none", gap: 10 }} aria-label="Allowance home">
            <span style={{ width: 44, height: 44, borderRadius: 14, background: "#111", display: "flex", alignItems: "center", justifyContent: "center" }}><LockIcon color="#FFD84D" /></span>
            <span style={{ fontWeight: 800, fontSize: 22, letterSpacing: "-0.03em" }}>allowance</span>
          </a>
          <div className="row wrap">
            <a href="#how" className="pill w" style={{ textDecoration: "none" }}>How it works</a>
            <a href="/app" className="btn k">Open app</a>
          </div>
        </nav>

        <div className="row wrap" style={{ flex: 1, alignItems: "center", gap: 40, paddingBottom: 56 }}>
          <div style={{ flex: "1 1 520px", minWidth: 0 }}>
            <div className="pill k in" style={{ color: "#FFD84D", animationDelay: ".1s" }}><span className="live" /> Live on HSK Chain · settles through HSP</div>
            <h1 className="in" style={{ fontSize: "clamp(48px, 7.4vw, 112px)", lineHeight: 0.95, fontWeight: 800, letterSpacing: "-0.055em", margin: "28px 0 0", animationDelay: ".18s" }}>
              Give your AI<br />agent an<br />allowance.
            </h1>
            <p className="in" style={{ fontSize: "clamp(17px, 1.5vw, 21px)", fontWeight: 500, lineHeight: 1.5, maxWidth: 520, margin: "28px 0 0", animationDelay: ".26s" }}>
              Agents can pay each other now. Allowance is the spending limit that makes it safe to let them. Write the rules in plain English; the chain enforces them.
            </p>
            <div className="row wrap in" style={{ marginTop: 32, animationDelay: ".34s" }}>
              <a href="/setup" className="btn k" style={{ minHeight: 60, padding: "0 30px", fontSize: 16 }}>Set an allowance →</a>
              <a href="/app" className="btn w" style={{ minHeight: 60, padding: "0 30px", fontSize: 16 }}>See the live demo</a>
            </div>
          </div>
          <div style={{ flex: "1 1 380px", position: "relative", minHeight: 480, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ position: "absolute", width: 380, height: 380, borderRadius: "50%", background: "#111", transform: `translateY(${y * -0.08}px)` }} />
            <div style={{ position: "relative", transform: `translateY(${y * -0.18}px)` }} onMouseEnter={() => setLocked(false)} onMouseLeave={() => setLocked(true)}>
              <div className="float"><Padlock size={230} shackle="#FFD84D" body="#FFFFFF" hole="#111" open={!locked} /></div>
            </div>
            <Chip style={{ top: 40, left: 0, transform: `translateY(${y * -0.12}px)` }} delay={0.2}>✓ $1.50 paid to Datahound</Chip>
            <Chip cls="k" style={{ bottom: 70, right: 0, color: "#FFD84D", transform: `translateY(${y * -0.28}px)` }} delay={0.8}>✕ Blocked: not on your list</Chip>
            <Chip style={{ bottom: 10, left: 20, transform: `translateY(${y * -0.22}px)` }} delay={1.4}>? Needs your OK · $1.50</Chip>
          </div>
        </div>
      </section>

      {/* MARQUEE */}
      <div className="k" style={{ borderRadius: 999, overflow: "hidden", marginTop: 24, padding: "18px 0" }} aria-hidden="true">
        <div style={{ display: "flex", width: "max-content", animation: "marquee 28s linear infinite" }}>
          {[0, 1].map((k) => (
            <div key={k} className="row" style={{ gap: 40, paddingRight: 40, fontSize: 18, fontWeight: 700, whiteSpace: "nowrap" }}>
              {["Daily limits", "Per-payment caps", "Only agents you allow", "Ask-me line", "Rules that expire", "Receipts on-chain", "HSP settlement", "One-tap approvals"].map((t) => (
                <span key={t} className="row" style={{ gap: 40 }}>{t}<span style={{ color: "#FFD84D" }}>●</span></span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* HOW */}
      <section id="how" style={{ maxWidth: 1344, margin: "120px auto 0" }}>
        <Reveal><h2 style={{ fontSize: "clamp(36px, 5vw, 72px)", fontWeight: 800, letterSpacing: "-0.05em", lineHeight: 1, margin: 0 }}>Three steps.<br />No blank cheques.</h2></Reveal>
        <div className="row wrap" style={{ gap: 20, marginTop: 56, alignItems: "stretch" }}>
          {[
            ["01", "Say it in plain English", "“Up to $20 a day on data APIs, max $2 per call, ask me above $10.” Claude turns it into a policy you can read.", "y"],
            ["02", "Lock it on-chain", "One signature writes the policy into your vault on HSK Chain. Your agent only ever gets the money for the payment in hand.", "k"],
            ["03", "Let it pay", "Your agent pays other agents through HSP. Inside the rules it just pays. Above your line, you get a one-tap OK. Outside, it's blocked.", "c"],
          ].map(([n, t, d, c], i) => (
            <Reveal key={n} delay={i * 140} className={`tile ${c} lift`} style={{ flex: "1 1 320px", padding: 36, minHeight: 360, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <span style={{ fontSize: 96, fontWeight: 300, letterSpacing: "-0.06em", lineHeight: 1 }}>{n}</span>
              <div><h3 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", margin: "0 0 12px" }}>{t}</h3><p style={{ fontSize: 16, lineHeight: 1.55, margin: 0, fontWeight: 500 }}>{d}</p></div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* PHONES */}
      <section ref={phonesRef} className="tile y" style={{ marginTop: 120, padding: "88px 24px 200px", overflow: "hidden" }}>
        <Reveal style={{ textAlign: "center" }}><h2 style={{ fontSize: "clamp(32px, 4.5vw, 64px)", fontWeight: 800, letterSpacing: "-0.05em", margin: 0 }}>You're in charge,<br />wherever you are.</h2></Reveal>
        <div className="row" style={{ justifyContent: "center", gap: 40, marginTop: 64, alignItems: "flex-start", flexWrap: "wrap" }}>
          <Phone dark style={{ marginTop: 80, transform: `translateY(${(0.5 - phones) * 100}px)` }}>
            <div className="between" style={{ fontSize: 13 }}><span>allowance</span><span style={{ color: "#FFD84D" }}>58:12 to decide</span></div>
            <div style={{ alignSelf: "center", marginTop: 30 }} className="float"><Padlock size={150} /></div>
            <div style={{ textAlign: "center", fontSize: 14, marginTop: 18 }}>Research agent wants to pay</div>
            <div className="big" style={{ textAlign: "center", fontSize: 56, marginTop: 6 }}>$1.50</div>
            <div style={{ textAlign: "center", fontWeight: 600 }}>to Datahound</div>
            <div className="stack" style={{ marginTop: "auto", gap: 10 }}><span className="btn y">Approve</span><span className="btn w">Deny</span></div>
          </Phone>
          <Phone style={{ transform: `translateY(${(0.5 - phones) * -60}px)` }}>
            <div className="between"><span style={{ fontSize: 20, fontWeight: 700 }}>Today</span><span className="pill c" style={{ fontSize: 12, padding: "8px 12px" }}>Research agent</span></div>
            <div style={{ alignSelf: "center", marginTop: 24 }}>
              <Gauge value={phones > 0.25 ? 0.725 : 0} marker={0.5} size={210} track="#FFF6D1" bar="#111">
                <div className="big" style={{ fontSize: 34 }}>$14.50</div><div style={{ fontSize: 12 }}>of $20.00</div>
              </Gauge>
            </div>
            <div className="row" style={{ gap: 10, marginTop: 22 }}>
              <div className="tile y" style={{ flex: 1, padding: 16, borderRadius: 22 }}><div style={{ fontSize: 12 }}>Left</div><div style={{ fontSize: 24, fontWeight: 600 }}>$5.50</div></div>
              <div className="tile k" style={{ flex: 1, padding: 16, borderRadius: 22 }}><div style={{ fontSize: 12 }}>Payments</div><div style={{ fontSize: 24, fontWeight: 600 }}>10</div></div>
            </div>
            <div className="row c" style={{ borderRadius: 22, padding: "12px 14px", marginTop: 10 }}><span className="dot y" style={{ width: 38, height: 38, flex: "0 0 38px" }}>D</span><div style={{ flex: 1 }}><b style={{ fontSize: 14 }}>Datahound</b><div style={{ fontSize: 12 }}>Market data</div></div><b>−$2.00</b></div>
          </Phone>
          <Phone dark style={{ marginTop: 80, transform: `translateY(${(0.5 - phones) * 100}px)` }}>
            <div style={{ fontSize: 13 }}>Receipt</div>
            <div style={{ width: 88, height: 88, borderRadius: "50%", background: "#FFD84D", alignSelf: "center", marginTop: 36, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </div>
            <div className="big" style={{ textAlign: "center", fontSize: 52, marginTop: 20 }}>$1.50</div>
            <div style={{ textAlign: "center", fontWeight: 600 }}>Paid to Datahound</div>
            <div className="w stack" style={{ borderRadius: 24, padding: 18, marginTop: 26, gap: 10, fontSize: 13 }}>
              {[["Approved by", "You"], ["Settled via", "HSP"], ["Network", "HSK Chain"], ["Receipt", "on-chain"]].map(([a, b]) => <div key={a} className="between"><span>{a}</span><b>{b}</b></div>)}
            </div>
          </Phone>
        </div>
      </section>

      {/* WHY */}
      <section style={{ maxWidth: 1344, margin: "120px auto 0" }}>
        <div className="bento">
          <Reveal className="tile k span2 lift" style={{ padding: 40, minHeight: 440, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <span className="pill y" style={{ alignSelf: "flex-start" }}>The guarantee</span>
            <div>
              <h3 style={{ fontSize: "clamp(30px, 3.4vw, 48px)", fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1.05, margin: 0 }}>Your agent never holds more than the payment in hand.</h3>
              <p style={{ fontSize: 17, lineHeight: 1.55, fontWeight: 500, marginTop: 18, maxWidth: 560 }}>The money sits in a vault contract. The agent asks for exactly one payment at a time, and the contract checks your rules before anything moves. Even a hacked agent can't spend past your limit.</p>
            </div>
          </Reveal>
          <Reveal delay={120} className="tile y lift" style={{ minHeight: 210, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <span className="big" style={{ fontSize: 64 }}>8</span><b style={{ fontSize: 17 }}>reasons a payment can be stopped, each one named in your feed</b>
          </Reveal>
          <Reveal delay={200} className="tile c lift" style={{ minHeight: 210, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <span className="big" style={{ fontSize: 64 }}>1 tap</span><b style={{ fontSize: 17 }}>to approve or deny anything above your line</b>
          </Reveal>
          <Reveal delay={280} className="tile c lift" style={{ minHeight: 210, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <span className="big" style={{ fontSize: 64 }}>HSP</span><b style={{ fontSize: 17 }}>settles every payment, signed by the agent's own wallet</b>
          </Reveal>
          <Reveal delay={360} className="tile y lift" style={{ minHeight: 210, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <span className="big" style={{ fontSize: 64 }}>0</span><b style={{ fontSize: 17 }}>private keys in your terminal. You sign in your wallet.</b>
          </Reveal>
        </div>
      </section>

      {/* CTA */}
      <Reveal as="section" className="tile k" style={{ maxWidth: 1344, margin: "120px auto 0", padding: "72px clamp(24px, 5vw, 72px)", display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ fontSize: "clamp(34px, 5vw, 72px)", fontWeight: 800, letterSpacing: "-0.05em", lineHeight: 1, margin: 0 }}>Set the limit.<br /><span style={{ color: "#FFD84D" }}>Let it pay.</span></h2>
        <a href="/setup" className="btn y" style={{ minHeight: 64, padding: "0 36px", fontSize: 17 }}>Give your agent an allowance →</a>
      </Reveal>
      <footer className="between wrap" style={{ maxWidth: 1344, margin: "40px auto 16px", fontSize: 14, fontWeight: 600 }}>
        <span>Allowance · built for the HSK Chain Horizon Hackathon</span>
        <span>HSK Chain · HSP · AP2 Payment Mandates</span>
      </footer>
    </div>
  );
}

function Phone({ children, dark, style }) {
  return (
    <div className={`stack ${dark ? "k" : "w"}`} style={{ width: 330, height: 700, borderRadius: 52, border: "10px solid #111", padding: "36px 24px 26px", transition: "transform .2s linear", ...style }}>{children}</div>
  );
}
