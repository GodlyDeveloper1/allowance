import { useCallback, useEffect, useState } from "react";
import { formatEther, parseEther } from "viem";
import { useApp } from "../App.jsx";
import { publicClient, sendValue, walletError } from "../lib/wallet.js";
import { tokenAbi } from "../lib/vault.js";
import { money, short } from "../lib/format.js";
import { explorerAddr } from "../lib/chains.js";
import { Spinner } from "./bits.jsx";

const LOW_GAS = 0.005;

/** One balance card. Defined outside Balances so it isn't rebuilt (and re-animated) on every update. */
function Card({ title, cls, addr, rows, children, delay, chainId }) {
  return (
    <div className={`tile ${cls} in lift stack`} style={{ flex: "1 1 280px", minWidth: 0, gap: 14, animationDelay: delay }}>
      <div className="between">
        <span className="label" style={{ fontWeight: 600 }}>{title}</span>
        {addr && (explorerAddr(chainId, addr)
          ? <a href={explorerAddr(chainId, addr)} target="_blank" rel="noreferrer" className={`pill ${cls === "k" ? "w" : "w"}`} style={{ padding: "6px 12px", fontSize: 12, textDecoration: "none", color: "#111" }}>{short(addr)} ↗</a>
          : <span className="pill w" style={{ padding: "6px 12px", fontSize: 12 }}>{short(addr)}</span>)}
      </div>
      <div className="row wrap" style={{ gap: 28, alignItems: "flex-end" }}>
        {rows.map(([label, value, warn]) => (
          <div key={label}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
            <div className="big" style={{ fontSize: 34, marginTop: 4 }}>{value}</div>
            {warn && <div style={{ fontSize: 12, fontWeight: 700, marginTop: 6, color: cls === "k" ? "#FFD84D" : "#111" }}>{warn}</div>}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}


/** Balances of your wallet, your agent's wallet and the vault, refreshed live. */
export default function Balances({ agentAddress }) {
  const { config, data, account, notify } = useApp();
  const [b, setB] = useState(null);
  const [topping, setTopping] = useState(false);
  const coin = config.chainId === 31337 ? "ETH" : "HSK";

  const load = useCallback(async () => {
    if (!data?.token) return;
    const pub = publicClient(config.chainId);
    const one = async (addr) => {
      if (!addr) return null;
      const [gas, usd] = await Promise.all([
        pub.getBalance({ address: addr }),
        pub.readContract({ address: data.token, abi: tokenAbi, functionName: "balanceOf", args: [addr] }),
      ]);
      return { addr, gas: Number(formatEther(gas)), usd };
    };
    try {
      const [you, agent] = await Promise.all([one(account), one(agentAddress || data.agent)]);
      const next = { you, agent };
      const key = (x) => JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      setB((prev) => (prev && key(prev) === key(next) ? prev : next));
    } catch {}
  }, [config.chainId, data?.token, data?.agent, account, agentAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); const id = setInterval(load, 8000); return () => clearInterval(id); }, [load]);

  async function topUp() {
    setTopping(true);
    try {
      await sendValue(config.chainId, account, b.agent.addr, parseEther("0.03"));
      notify(`Sent 0.03 ${coin} to your agent for fees.`);
      await load();
    } catch (e) { notify(walletError(e)); }
    finally { setTopping(false); }
  }

  const fmtGas = (g) => (g == null ? "…" : g < 0.0001 && g > 0 ? `<0.0001 ${coin}` : `${g.toFixed(4)} ${coin}`);
  const agentLow = b?.agent && b.agent.gas < LOW_GAS;

  return (
    <section>
      <div className="between" style={{ padding: "0 8px 12px" }}>
        <h2 className="h2">Balances</h2>
        <button type="button" className="pill c" onClick={load}>{b ? "Refresh" : <><Spinner /> Reading…</>}</button>
      </div>
      <div className="row wrap" style={{ gap: 20, alignItems: "stretch" }}>
        <Card chainId={config.chainId} title="Your wallet" cls="c" addr={b?.you?.addr} delay=".05s"
          rows={b?.you ? [["For fees", fmtGas(b.you.gas), b.you.gas < LOW_GAS ? "Low: get some at faucet.hsk.xyz" : null], ["Test dollars", money(b.you.usd)]] : [["", account ? "…" : "Connect your wallet"]]} />
        <Card chainId={config.chainId} title="Your agent's wallet" cls="k" addr={b?.agent?.addr} delay=".1s"
          rows={b?.agent ? [["For fees", fmtGas(b.agent.gas), agentLow ? "Too low to pay fees" : null], ["Test dollars in hand", money(b.agent.usd)]] : [["", "…"]]}>
          {agentLow && (account
            ? <button type="button" className="btn y" disabled={topping} onClick={topUp}>{topping ? <Spinner /> : null} Top up 0.03 {coin} from your wallet</button>
            : <span style={{ fontSize: 13 }}>Connect your wallet to top it up.</span>)}
        </Card>
        <Card chainId={config.chainId} title="The vault" cls="y" addr={config.vault} delay=".15s"
          rows={[["Guarding", money(data?.balance ?? 0)], ["Left today", money(data?.remainingToday ?? 0)]]} />
      </div>
    </section>
  );
}
