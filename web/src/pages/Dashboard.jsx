import { useEffect, useState } from "react";
import { useApp } from "../App.jsx";
import { Gauge, CountUp, LockIcon, Spinner } from "../components/bits.jsx";
import { money, toUsd, nameOf, ago, resetsIn, short, isPublicTestWallet, rememberName } from "../lib/format.js";
import { zeroHash, parseEther } from "viem";
import { sendValue, walletError } from "../lib/wallet.js";
import { REASON_TEXT } from "../lib/vault.js";
import { runAgent } from "../lib/agent.js";
import { WalletMenu } from "../components/wallet.jsx";
import Balances from "../components/Balances.jsx";
import { explorerTx } from "../lib/chains.js";

const STATUS = {
  paid: { label: "Paid", bg: "#111", fg: "#fff" },
  approved: { label: "Approved", bg: "#FFD84D", fg: "#111" },
  blocked: { label: "Blocked", bg: "#fff", fg: "#111" },
  denied: { label: "Denied", bg: "#fff", fg: "#111" },
  refunded: { label: "Refunded", bg: "#fff", fg: "#111" },
};

export default function Dashboard() {
  const { config, data, loadErr, account, connectWallet, ownerSend, busy, isOwner, notify, events } = useApp();
  const [running, setRunning] = useState(false);
  const [health, setHealth] = useState(null);
  const [card, setCard] = useState(null);
  const [fixing, setFixing] = useState(null);
  useEffect(() => {
    fetch(`${config.agentUrl}/health`).then((r) => r.json()).then(setHealth).catch(() => setHealth(null));
    fetch("http://localhost:4002/.well-known/agent-card.json").then((r) => r.json()).then(setCard).catch(() => setCard(null));
  }, [config.agentUrl, config.vault]);

  // Everything that doesn't match your real, running agents, in plain words, plus the fix for each.
  const realChain = config.chainId !== 31337;
  const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();
  const fixes = [];
  if (data) {
    const myAgent = health?.agent && health.chainId === config.chainId ? health.agent : null;
    if (myAgent && !same(myAgent, data.agent)) fixes.push({ label: "Put your real research agent on the vault", fn: "setAgent", args: [myAgent] });
    const mySeller = card?.payTo && card.chainId === config.chainId ? card : null;
    if (mySeller && !data.policy.anyPayee && !data.payees.some((p) => same(p.address, mySeller.payTo)))
      fixes.push({ label: `Let it pay your real ${mySeller.name}`, fn: "setPayee", args: [mySeller.payTo, true, zeroHash], name: [mySeller.payTo, mySeller.name] });
    if (realChain) for (const p of data.payees) if (isPublicTestWallet(p.address)) fixes.push({ label: `Remove the practice shop ${short(p.address)}`, fn: "setPayee", args: [p.address, false, zeroHash] });
    if (myAgent && typeof health.gas === "number" && health.gas < 0.005) fixes.push({ label: `Send your agent 0.03 ${config.chainId === 31337 ? "ETH" : "HSK"} for network fees`, topUp: myAgent });
  }
  const agentStillWrong = data && realChain && isPublicTestWallet(data.agent) && !fixes.some((f) => f.fn === "setAgent");

  async function fixAll() {
    for (let i = 0; i < fixes.length; i++) {
      const f = fixes[i];
      setFixing(`${i + 1} of ${fixes.length}: ${f.label}. Confirm in MetaMask.`);
      let ok;
      if (f.topUp) {
        try { await sendValue(config.chainId, account, f.topUp, parseEther("0.03")); ok = true; notify("Sent. Your agent can pay its fees now."); }
        catch (e) { notify(walletError(e)); ok = false; }
      } else ok = await ownerSend(f.fn, f.args, `Done: ${f.label.toLowerCase()}.`);
      if (!ok) { setFixing(null); return; }
      if (f.name) rememberName(...f.name);
    }
    setFixing(null);
    notify("All fixed. Your vault now matches your agents.");
    fetch(`${config.agentUrl}/health`).then((r) => r.json()).then(setHealth).catch(() => {});
  }
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  if (!config.vault) return <Empty />;

  const cap = data ? toUsd(data.policy.dailyCap) : 0;
  const spent = data ? toUsd(data.spentToday) : 0;
  const ask = data ? toUsd(data.policy.approvalThreshold) : 0;
  const week = data?.week?.map(toUsd) || [];
  const weekMax = Math.max(cap, ...week, 1);
  const lastAgentEvent = [...events].reverse().find((e) => e.type !== "terms");

  // The lines agents/.env needs for this vault, ready to paste.
  function copyEnv() {
    const lines = [
      `NETWORK=${config.chainId === 177 ? "hskMainnet" : config.chainId === 133 ? "hskTestnet" : "local"}`,
      `VAULT_ADDRESS=${config.vault}`,
      `TOKEN_ADDRESS=${data?.token || config.token || ""}`,
    ].join("\n");
    navigator.clipboard?.writeText(lines).then(() => notify("Copied the vault settings for your agents."), () => notify(lines));
  }

  async function run() {
    setRunning(true);
    try { await runAgent(config.agentUrl, 6, "BTC market mood"); notify("The research agent started buying data."); }
    catch (e) { notify(`Couldn't reach the payment agent at ${config.agentUrl}. Is it running?`); }
    finally { setTimeout(() => setRunning(false), 1500); }
  }

  return (
    <>
      <header className="between wrap in" style={{ padding: "8px 8px 0" }}>
        <div>
          <div className="label">{today}</div>
          <h1 className="h1" style={{ marginTop: 4 }}>Your agents' allowance</h1>
        </div>
        <div className="row wrap">
          <span className="pill c"><span className="live" /> {config.chainId === 177 ? "HSK Chain" : config.chainId === 133 ? "HSK Chain testnet" : "Local chain"}</span>
          <button type="button" className="pill c" title="Copy the settings your agents need" onClick={copyEnv} style={{ minHeight: 44 }}>
            Vault {short(config.vault)}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="3" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
          </button>
          <button className="btn y" onClick={run} disabled={running}>{running ? <Spinner /> : "▶"} Run research agent</button>
          {isOwner && data && <button className="btn w" style={{ boxShadow: "inset 0 0 0 2px #111" }} disabled={busy === "setPaused"} onClick={() => ownerSend("setPaused", [!data.paused], data.paused ? "Spending resumed." : "All spending paused.")}>{data.paused ? "Resume spending" : "Pause all spending"}</button>}
          <WalletMenu />
        </div>
      </header>

      {loadErr && <div className="tile c pop"><b>Can't read the vault right now.</b> <span className="muted">{loadErr}</span></div>}
      {(fixes.length > 0 || agentStillWrong) && (
        <div className="tile k pop" style={{ padding: 32 }}>
          <div className="between wrap" style={{ alignItems: "flex-start", gap: 20 }}>
            <div style={{ maxWidth: 640 }}>
              <div style={{ color: "#FFD84D", fontWeight: 800, fontSize: 22, letterSpacing: "-0.02em" }}>Two quick fixes before your agent can pay.</div>
              <p style={{ margin: "10px 0 0", lineHeight: 1.55, fontWeight: 500 }}>
                Your money and rules are fine. The vault just needs to know your real agent and shop (it still has the practice ones from the local test),
                and your agent needs a little HSK to pay network fees. Press the button and confirm each step in MetaMask.
              </p>
              <ol style={{ margin: "14px 0 0", paddingLeft: 20, lineHeight: 1.8, fontWeight: 600 }}>
                {fixes.map((f) => <li key={f.label}>{f.label}</li>)}
              </ol>
              {agentStillWrong && <p style={{ fontWeight: 600 }}>Start your agents (<b>npm start</b> in the agents folder) so I know your real agent's address, then refresh this page.</p>}
            </div>
            {fixes.length > 0 && (
              isOwner
                ? <button type="button" className="btn y" style={{ minHeight: 60, padding: "0 32px", fontSize: 16 }} disabled={!!fixing} onClick={fixAll}>{fixing ? <Spinner /> : null} {fixing ? "Fixing…" : `Fix it (${fixes.length} confirmation${fixes.length === 1 ? "" : "s"})`}</button>
                : <button type="button" className="btn y" style={{ minHeight: 60 }} onClick={() => connectWallet()}>Connect the owner's wallet to fix</button>
            )}
          </div>
          {fixing && <div className="pop" style={{ marginTop: 16, background: "#262626", borderRadius: 16, padding: "12px 16px", fontWeight: 600 }}>{fixing}</div>}
        </div>
      )}
      {data?.paused && <div className="tile k pop row"><LockIcon color="#FFD84D" /> <b>Spending is paused.</b> <span>Your agent can't move anything until you resume.</span></div>}

      <section className="bento">
        <div className="tile y span2 in" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center", justifyContent: "space-between", minHeight: 420, padding: 32 }}>
          <div className="stack" style={{ gap: 12, flex: "1 1 200px" }}>
            <span className="pill k" style={{ alignSelf: "flex-start", color: "#FFD84D", padding: "8px 14px" }}>Research agent · today</span>
            <div className="label" style={{ fontSize: 18, marginTop: 18 }}>Spent</div>
            <div className="big" style={{ fontSize: "clamp(56px, 6vw, 80px)" }}><CountUp value={spent} prefix="$" /></div>
            <div className="label" style={{ fontSize: 16 }}>of your <b style={{ fontWeight: 800 }}>{money(data?.policy.dailyCap ?? 0)}</b> daily limit</div>
            <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
              <span className="pill w">{money(data?.remainingToday ?? 0)} left</span>
              <span className="pill w">Resets in {resetsIn()}</span>
            </div>
          </div>
          <Gauge value={cap ? spent / cap : 0} marker={cap && ask ? ask / cap : 0}>
            <div style={{ fontSize: 46, fontWeight: 700, letterSpacing: "-0.04em" }}>{cap ? Math.round((spent / cap) * 100) : 0}%</div>
            <div style={{ fontSize: 13, fontWeight: 500 }}>of limit used</div>
            {ask > 0 && <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8 }}>○ ask-me line at ${ask}</div>}
          </Gauge>
        </div>

        <div className="tile k in lift between" style={{ flexDirection: "column", alignItems: "stretch", minHeight: 200, animationDelay: ".08s" }}>
          <div className="label">Vault balance</div>
          <div>
            <div className="big" style={{ fontSize: 44 }}><CountUp value={toUsd(data?.balance ?? 0)} /></div>
            <div style={{ fontSize: 13 }}>USDC · guarded by your rules</div>
          </div>
          <div className="float" style={{ position: "absolute", right: 20, top: 18 }}>
            <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#FFD84D" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" /><rect x="4" y="11" width="16" height="10" rx="3" fill="#FFD84D" /><circle cx="12" cy="16" r="1.6" fill="#111" stroke="none" /></svg>
          </div>
        </div>

        <div className="tile c in lift between" style={{ flexDirection: "column", alignItems: "stretch", minHeight: 200, animationDelay: ".14s" }}>
          <div className="between label"><span>Last 7 days</span><b>${week.reduce((a, b) => a + b, 0).toFixed(2)}</b></div>
          <div className="row" style={{ alignItems: "flex-end", gap: 8, height: 96 }}>
            {week.map((v, i) => (
              <div key={i} title={`$${v.toFixed(2)}`} style={{ flex: 1, borderRadius: 10, minHeight: 6, height: `${Math.max(6, (v / weekMax) * 96)}px`, background: i === 6 ? "#111" : "#FFD84D", transition: "height 1s cubic-bezier(.2,.8,.2,1)" }} />
            ))}
          </div>
          <div className="between" style={{ fontSize: 11, fontWeight: 600 }}>
            {[...Array(7)].map((_, i) => <span key={i}>{new Date(Date.now() - (6 - i) * 86400000).toLocaleDateString("en-GB", { weekday: "narrow" })}</span>)}
          </div>
        </div>

        <div className="tile c in lift between" style={{ flexDirection: "column", alignItems: "stretch", minHeight: 200, animationDelay: ".2s" }}>
          <div className="between"><span className="label">Blocked today</span><span className="pill k" style={{ padding: "6px 10px", fontSize: 11 }}>STOPPED</span></div>
          <div className="big" style={{ fontSize: 64 }}>{data?.blockedToday ?? 0}</div>
          <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.4 }}>
            {(() => { const b = data?.feed.find((f) => f.kind === "blocked"); return b ? `${nameOf(b.payee)} tried to charge ${money(b.amount)}. ${REASON_TEXT[b.reason]}.` : "Nothing has been blocked yet."; })()}
          </div>
        </div>

        <div className="tile k in lift between" style={{ flexDirection: "column", alignItems: "stretch", minHeight: 200, animationDelay: ".26s" }}>
          <div className="label">Allowed agents</div>
          <div className="row" style={{ gap: 0 }}>
            {(data?.payees || []).slice(0, 3).map((p, i) => (
              <span key={p.address} title={nameOf(p.address)} style={{ width: 52, height: 52, borderRadius: "50%", background: ["#FFD84D", "#fff", "#FFF6D1"][i], color: "#111", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, border: "4px solid #111", marginLeft: i ? -14 : 0 }}>{nameOf(p.address).replace(/^0x/, "").slice(0, 1).toUpperCase()}</span>
            ))}
            {data?.policy.anyPayee ? <span className="pill y">Anyone</span> : data && data.payees.length === 0 && <a href="/setup" className="pill y" style={{ textDecoration: "none" }}>+ Allow an agent</a>}
          </div>
          <div style={{ fontSize: 13 }}>{data?.policy.anyPayee ? "Any agent can be paid" : `${data?.payees?.length ?? 0} agent${data?.payees?.length === 1 ? "" : "s"} on your list`}</div>
        </div>
      </section>

      <Balances agentAddress={health?.agent && health.chainId === config.chainId ? health.agent : null} />

      <section className="row wrap" style={{ alignItems: "stretch", gap: 20 }}>
        <div className="tile c in" style={{ flex: "999 1 520px", minWidth: 0, animationDelay: ".32s" }}>
          <div className="between" style={{ marginBottom: 6 }}>
            <h2 className="h2">Payments</h2>
            {lastAgentEvent && lastAgentEvent.type !== "error" && <span className="pill w" style={{ maxWidth: "60%", overflow: "hidden", textOverflow: "ellipsis" }}><span className="live" /> Agent: {lastAgentEvent.type}{lastAgentEvent.amount ? ` ${lastAgentEvent.amount}` : ""}</span>}
          </div>
          {lastAgentEvent?.type === "error" && (
            <div className="feedrow pop" style={{ background: "#111", color: "#fff", alignItems: "flex-start" }}>
              <span className="dot" style={{ background: "#FFD84D", color: "#111", boxShadow: "none" }}>!</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: "#FFD84D" }}>Your agent stopped</div>
                <div style={{ fontSize: 14, marginTop: 4, lineHeight: 1.5 }}>{lastAgentEvent.error}</div>
              </div>
            </div>
          )}
          {!data && <div className="feedrow"><Spinner /> Reading your vault…</div>}
          {data?.feed.length === 0 && <div className="feedrow">No payments yet. Press “Run research agent” to start the demo.</div>}
          {data?.feed.slice(0, 8).map((f) => {
            const s = STATUS[f.kind];
            const link = explorerTx(config.chainId, f.receipt && !/^0x0+$/.test(f.receipt) ? f.receipt : f.tx);
            return (
              <div key={f.key} className="feedrow pop">
                <span className="dot" style={{ background: s.bg, color: s.fg }}>{nameOf(f.payee).replace(/^0x/, "").slice(0, 1).toUpperCase()}</span>
                <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{nameOf(f.payee)}</div>
                  <div style={{ fontSize: 13, fontWeight: 500, marginTop: 3 }}>
                    {f.kind === "blocked" || f.kind === "denied" ? REASON_TEXT[f.reason] || "Stopped" : f.kind === "approved" ? "You approved it" : f.settled ? "Settled through HSP" : "Paying through HSP…"} · {ago(f.at)}
                  </div>
                </div>
                {link ? <a href={link} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 600, width: 110 }}>{short(f.receipt && !/^0x0+$/.test(f.receipt) ? f.receipt : f.tx)}</a> : <span style={{ fontSize: 13, width: 110 }}>{short(f.tx)}</span>}
                <span style={{ fontSize: 18, fontWeight: 700, width: 74, textAlign: "right" }}>{money(f.amount)}</span>
                <span className="status" style={{ background: s.bg, color: s.fg }}>{s.label}</span>
              </div>
            );
          })}
          {data?.feed.length > 8 && <a href="/activity" className="btn w" style={{ marginTop: 14 }}>See everything</a>}
        </div>

        <div className="stack" style={{ flex: "1 1 340px", minWidth: 0, gap: 20 }}>
          {data?.pending.map((p, i) => (
            <div key={String(p.id)} className="tile k pop" style={{ animationDelay: `${i * 0.08}s` }}>
              <div className="row" style={{ gap: 10 }}><span className="live" style={{ color: "#FFD84D" }} /><span className="label">Needs your OK</span></div>
              <div className="big" style={{ fontSize: 54, marginTop: 16 }}>{money(p.amount)}</div>
              <div style={{ fontSize: 17, fontWeight: 600, marginTop: 4 }}>Research agent → {nameOf(p.payee)}</div>
              <div style={{ fontSize: 13, lineHeight: 1.5, marginTop: 8 }}>{REASON_TEXT[p.reason]}. Spent so far: {money(data.spentToday)}.</div>
              {isOwner ? (
                <div className="row" style={{ gap: 10, marginTop: 22 }}>
                  <button className="btn y" style={{ flex: 1, minHeight: 56 }} disabled={!!busy} onClick={() => ownerSend("approve", [p.id], "Approved. Your agent is paying now.")}>{busy === "approve" ? <Spinner /> : "Approve"}</button>
                  <button className="btn w" style={{ flex: 1, minHeight: 56 }} disabled={!!busy} onClick={() => ownerSend("deny", [p.id], "Denied. Nothing moved.")}>{busy === "deny" ? <Spinner /> : "Deny"}</button>
                </div>
              ) : (
                <button className="btn y" style={{ width: "100%", marginTop: 22 }} onClick={() => connectWallet()}>{account ? "Only the vault owner can decide" : "Connect wallet to decide"}</button>
              )}
            </div>
          ))}

          <div className="tile y in" style={{ flex: 1, animationDelay: ".44s" }}>
            <div className="between"><span className="label" style={{ fontWeight: 600 }}>Your rules</span><a href="/rules" className="pill w" style={{ textDecoration: "none" }}>Change</a></div>
            <p style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.4, margin: "12px 0 18px", letterSpacing: "-0.01em" }}>“{data?.rulesText || "Your rules"}”</p>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="pill w" style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700 }}>{money(data?.policy.dailyCap ?? 0)} / day</span>
              <span className="pill w" style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700 }}>{money(data?.policy.perPaymentCap ?? 0)} / call</span>
              {ask > 0 && <span className="pill w" style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700 }}>Ask above ${ask}</span>}
              <span className="pill k" style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700, color: "#FFD84D" }}>Locked on-chain</span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Empty() {
  return (
    <div className="tile y in" style={{ padding: 48, minHeight: 420, display: "flex", flexDirection: "column", justifyContent: "center", gap: 18 }}>
      <h1 className="h1">No vault yet.</h1>
      <p style={{ fontSize: 18, fontWeight: 500, maxWidth: 520, lineHeight: 1.5, margin: 0 }}>Write your rules, lock them into a vault on HSK Chain, and give your agent an allowance it can't go past.</p>
      <div className="row wrap"><a className="btn k" href="/setup">Set up your vault</a><a className="btn w" href="/#how">How it works</a></div>
    </div>
  );
}
