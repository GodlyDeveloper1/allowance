import { useApp } from "../App.jsx";
import { nameOf, money, ago, short } from "../lib/format.js";
import { REASON_TEXT } from "../lib/vault.js";
import { explorerTx } from "../lib/chains.js";

const STEP = {
  asking: ["Asking", "Asked the seller for payment terms"],
  terms: ["Terms", "Got the seller's terms and opened the HSP order"],
  released: ["Released", "The vault released exactly this payment to the agent"],
  asked: ["Asked you", "Waiting for your OK"],
  signed: ["Signed", "Signed the EIP-712 payment authorisation"],
  submitted: ["Sent", "Sent the Payment Mandate to the HSP gateway"],
  requote: ["Re-quoted", "The quote expired, so it asked HSP for a fresh one"],
  paid: ["Paid", "HSP confirmed the payment on HSK Chain"],
  delivered: ["Delivered", "The seller delivered the data"],
  blocked: ["Blocked", "The vault refused this payment"],
  denied: ["Denied", "You said no; nothing moved"],
  refused: ["Refused", "The signing firewall refused to sign"],
  failed: ["Failed", "Payment failed and the money went back to the vault"],
  "pending-confirmation": ["Pending", "Still waiting for HSP to confirm"],
  error: ["Error", "Something went wrong"],
};

export default function Activity() {
  const { events, data, config } = useApp();
  const live = [...events].reverse().filter((e) => STEP[e.type]);
  return (
    <>
      <header className="in" style={{ padding: "8px 8px 0" }}>
        <h1 className="h1">Agent activity</h1>
        <p className="label" style={{ marginTop: 8 }}>Every step the research agent takes, live, and every payment the vault recorded on-chain.</p>
      </header>
      <section className="row wrap" style={{ gap: 20, alignItems: "flex-start" }}>
        <div className="tile k in" style={{ flex: "1 1 420px", minWidth: 0 }}>
          <div className="between"><h2 className="h2">Live from the agent</h2><span className="pill y" style={{ fontSize: 12 }}><span className="live" /> {live.length ? "Connected" : "Waiting"}</span></div>
          {live.length === 0 && <p style={{ marginTop: 18 }}>No agent activity yet. Start the payment agent and press “Run research agent” on the dashboard.</p>}
          <div className="stack" style={{ gap: 8, marginTop: 18 }}>
            {live.slice(0, 40).map((e, i) => (
              <div key={e.at + e.type + i} className="row pop" style={{ gap: 12, background: "#262626", borderRadius: 18, padding: "12px 16px", alignItems: "flex-start" }}>
                <span className="pill" style={{ background: ["blocked", "denied", "failed", "refused", "error"].includes(e.type) ? "#fff" : e.type === "asked" || e.type === "paid" ? "#FFD84D" : "#111", color: ["blocked", "denied", "failed", "refused", "error", "asked", "paid"].includes(e.type) ? "#111" : "#fff", boxShadow: "inset 0 0 0 2px #FFD84D", fontSize: 11, padding: "6px 10px", minWidth: 86, justifyContent: "center" }}>{STEP[e.type][0]}</span>
                <div style={{ flex: 1, minWidth: 0, color: "#fff" }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{STEP[e.type][1]}{e.amount ? ` · ${e.amount}` : e.amount_usd ? ` · $${e.amount_usd}` : ""}</div>
                  <div style={{ fontSize: 12, marginTop: 3, wordBreak: "break-word" }}>
                    {e.reason || (e.seller && `${e.seller}`) || (e.data && `“${e.data.query}”: sentiment ${e.data.signals?.sentiment}`) || e.error || ""}
                    {e.hsp === "sim" && " · HSP simulated"} {" · "}{new Date(e.at).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="tile c in" style={{ flex: "1 1 420px", minWidth: 0, animationDelay: ".1s" }}>
          <h2 className="h2">On-chain record</h2>
          {!data && <p>Set up a vault to see its record.</p>}
          {data?.feed.map((f) => (
            <div key={f.key} className="feedrow">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{nameOf(f.payee)} · {money(f.amount)}</div>
                <div style={{ fontSize: 12, marginTop: 2 }}>{f.kind}{f.reason ? ` — ${REASON_TEXT[f.reason]}` : ""} · {ago(f.at)}</div>
              </div>
              {explorerTx(config.chainId, f.tx) ? <a href={explorerTx(config.chainId, f.tx)} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 600 }}>{short(f.tx)}</a> : <span style={{ fontSize: 13 }}>{short(f.tx)}</span>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
