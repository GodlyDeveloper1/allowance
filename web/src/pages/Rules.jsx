import { useEffect, useRef, useState } from "react";
import { keccak256, stringToHex } from "viem";
import { useApp } from "../App.jsx";
import { compile } from "../lib/agent.js";
import { applyChange } from "../lib/compile.js";
import { toRaw } from "../lib/format.js";
import { category } from "../lib/vault.js";
import { send, shortErr } from "../lib/wallet.js";
import { vaultAbi } from "../lib/vault.js";
import { Spinner } from "../components/bits.jsx";

export const DEFAULT_RULES = "Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10. Stop on 31 December.";
const ICONS = { dailyCap: "$", perPaymentCap: "1", payees: "✓", approvalThreshold: "?", expiresAt: "■" };

export function toPolicyArgs(compiled) {
  const p = compiled.policy;
  return {
    dailyCap: toRaw(p.dailyCap), perPaymentCap: toRaw(p.perPaymentCap || p.dailyCap),
    approvalThreshold: toRaw(p.approvalThreshold || 0), expiresAt: BigInt(p.expiresAt || 0), anyPayee: !!p.anyPayee,
  };
}
export const rulesUri = (text) => "data:text/plain," + encodeURIComponent(text);
export const rulesHash = (text) => keccak256(stringToHex(text));

/** Plain English in, compiled policy out, live. Used by Rules and Setup. */
export function useCompiled(text, agentUrl) {
  const [compiled, setCompiled] = useState(null);
  const [thinking, setThinking] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    setThinking(true);
    const t = setTimeout(async () => {
      const c = await compile(agentUrl, text);
      if (n === seq.current) { setCompiled(c); setThinking(false); }
    }, 450);
    return () => clearTimeout(t);
  }, [text, agentUrl]);
  return { compiled, thinking };
}

export function CompiledCard({ compiled, thinking, style }) {
  const ok = compiled && compiled.unclear.length === 0;
  return (
    <div className="tile k" style={{ padding: 32, ...style }}>
      <div className="between wrap">
        <span className="label" style={{ fontWeight: 600 }}>What your agent can do</span>
        <span className="pill y" style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700 }}>
          {thinking ? <><Spinner /> Reading…</> : ok ? `${compiled.lines.length} rules understood` : `${compiled?.unclear.length ?? 0} to fix`}
        </span>
      </div>
      <div className="stack" style={{ gap: 10, marginTop: 20 }}>
        {compiled?.lines.map((l, i) => (
          <div key={l.key + l.value} className="row pop" style={{ gap: 14, background: "#262626", borderRadius: 22, padding: "12px 18px 12px 12px", animationDelay: `${i * 0.07}s` }}>
            <span className="dot" style={{ background: i % 2 ? "#fff" : "#FFD84D", color: "#111", boxShadow: "none" }}>{ICONS[l.key] || "•"}</span>
            <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 600 }}>{l.title}</div><div style={{ fontSize: 12, marginTop: 2 }}>{l.said}</div></div>
            <span style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>{l.value}</span>
          </div>
        ))}
        {compiled?.unclear.map((u) => (
          <div key={u} className="row pop" style={{ gap: 12, background: "#FFD84D", color: "#111", borderRadius: 22, padding: "14px 18px", fontWeight: 600, fontSize: 14 }}>! {u}</div>
        ))}
      </div>
      {compiled && <div style={{ fontSize: 12, marginTop: 16 }}>Read by {compiled.source === "ai" ? "Claude" : "the rule parser"}</div>}
    </div>
  );
}

export default function Rules() {
  const { config, data, account, connectWallet, isOwner, notify, refresh } = useApp();
  const [text, setText] = useState(data?.rulesText || DEFAULT_RULES);
  const [change, setChange] = useState("");
  const [saving, setSaving] = useState(false);
  const { compiled, thinking } = useCompiled(text, config.agentUrl);
  useEffect(() => { if (data?.rulesText) setText((t) => (t === DEFAULT_RULES ? data.rulesText : t)); }, [data?.rulesText]);
  const add = (phrase) => setText((t) => applyChange(t, phrase));

  async function lock() {
    if (!account) return connectWallet();
    setSaving(true);
    try {
      for (const c of compiled.categories || []) {
        await send(config.chainId, account, { address: config.vault, abi: vaultAbi, functionName: "setCategory", args: [category(c), true] });
      }
      await send(config.chainId, account, { address: config.vault, abi: vaultAbi, functionName: "setPolicy", args: [toPolicyArgs(compiled), rulesHash(text), rulesUri(text)] });
      notify("New rules locked on-chain.");
      refresh();
    } catch (e) { notify(shortErr(e)); }
    finally { setSaving(false); }
  }

  return (
    <div style={{ maxWidth: 1344, width: "100%", margin: "0 auto" }}>
      <div className="between wrap in" style={{ alignItems: "flex-end", gap: 16, padding: "8px 8px 0" }}>
        <div>
          <span className="pill c">{config.vault ? "Your rules" : "Step 1 of 2"}</span>
          <h1 style={{ margin: "18px 0 0", fontSize: "clamp(40px, 5vw, 56px)", fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.05 }}>Tell your agent<br />how it may spend.</h1>
        </div>
        <p style={{ fontSize: 16, maxWidth: 380, lineHeight: 1.5, margin: 0, fontWeight: 500 }}>Write it like you'd say it. It becomes rules on HSK Chain, so nobody can break them, not even your agent.</p>
      </div>

      <div className="row wrap" style={{ gap: 20, marginTop: 40, alignItems: "stretch" }}>
        <div className="tile y in stack" style={{ flex: "1 1 520px", minWidth: 0, padding: 32 }}>
          <label htmlFor="rules" className="label" style={{ fontWeight: 600 }}>In your words</label>
          <textarea id="rules" rows={5} className="field" value={text} onChange={(e) => setText(e.target.value)}
            style={{ marginTop: 16, resize: "none", padding: 24, fontSize: 24, fontWeight: 600, lineHeight: 1.4, letterSpacing: "-0.01em" }} />
          <div className="label" style={{ fontWeight: 600, marginTop: 20 }}>Add a rule</div>
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            {["Stop on 31 December", "never ask me", "max $1 per call", "up to $50 a day"].map((p) => (
              <button key={p} className="pill k" style={{ minHeight: 44 }} onClick={() => add(p)}>+ {p}</button>
            ))}
          </div>
          <form className="row" style={{ marginTop: 20, gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (change.trim()) { add(change); setChange(""); } }}>
            <label htmlFor="chg" style={{ position: "absolute", left: -9999 }}>Change a limit</label>
            <input id="chg" className="field" placeholder="Tell it what to change, e.g. raise the daily limit to $25" value={change} onChange={(e) => setChange(e.target.value)} />
            <button className="btn k" type="submit" aria-label="Apply change" style={{ minHeight: 58 }}>→</button>
          </form>
        </div>
        <CompiledCard compiled={compiled} thinking={thinking} style={{ flex: "1 1 440px", minWidth: 0, animationDelay: ".12s" }} />
      </div>

      <div className="tile c in between wrap" style={{ marginTop: 20, padding: "20px 20px 20px 32px", animationDelay: ".24s" }}>
        <div className="row"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" /><rect x="4" y="11" width="16" height="10" rx="3" fill="#111" /></svg>
          <span style={{ fontSize: 16, fontWeight: 500 }}>{config.vault ? "One signature from your wallet updates the rules in your vault." : "Next: create your vault with these rules."}</span></div>
        {config.vault
          ? <button className="btn k" style={{ color: "#FFD84D", minHeight: 56, padding: "0 30px" }} disabled={saving || thinking || !compiled || compiled.unclear.length > 0 || (account && !isOwner)} onClick={lock}>{saving ? <Spinner /> : null} {account && !isOwner ? "Only the owner can change rules" : "Sign & lock rules"}</button>
          : <a className="btn k" style={{ color: "#FFD84D", minHeight: 56, padding: "0 30px" }} href="/setup" onClick={() => sessionStorage.setItem("allowance:draftRules", text)}>Create my vault →</a>}
      </div>
    </div>
  );
}
