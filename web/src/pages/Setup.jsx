import { useEffect, useState } from "react";
import { isAddress, getAddress, zeroHash } from "viem";
import { useApp } from "../App.jsx";
import { deploy, send, switchChain, walletError } from "../lib/wallet.js";
import { vaultAbi, vaultBytecode, tokenAbi, tokenBytecode, category } from "../lib/vault.js";
import { toRaw, rememberName, short, nameOf, isPublicTestWallet } from "../lib/format.js";
import { explorerAddr } from "../lib/chains.js";
import { useCompiled, CompiledCard, toPolicyArgs, rulesHash, rulesUri, DEFAULT_RULES } from "./Rules.jsx";
import { Spinner } from "../components/bits.jsx";
import { WalletMenu } from "../components/wallet.jsx";

const NETS = [
  { id: 177, name: "HSK mainnet", note: "The real chain. Costs a little HSK for gas." },
  { id: 133, name: "HSK testnet", note: "Free test money, for practice." },
  { id: 31337, name: "Local chain", note: "For development on this computer." },
];

export default function Setup() {
  const { config, updateConfig, account, connectWallet, notify } = useApp();
  const [chainId, setChainId] = useState(config.chainId || 177);
  const [text, setText] = useState(() => sessionStorage.getItem("allowance:draftRules") || DEFAULT_RULES);
  const { compiled, thinking } = useCompiled(text, config.agentUrl);
  const [useTestToken, setUseTestToken] = useState(true);
  const [tokenAddr, setTokenAddr] = useState("");
  const [deposit, setDeposit] = useState("50");
  const [agent, setAgent] = useState("");
  const [seller, setSeller] = useState({ address: "", name: "Datahound", cat: "data-api" });
  const [steps, setSteps] = useState([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => { if (chainId === 177) setDeposit("5"); }, [chainId]); // mainnet: test dollars cost nothing but gas
  // Pick up the running agents' addresses, but only if they're set up for the network chosen here
  // (otherwise a local demo's test wallets could end up guarding a real vault).
  const [running4, setRunning4] = useState({ agent: null, seller: null });
  useEffect(() => {
    fetch("http://localhost:4002/.well-known/agent-card.json").then((r) => r.json())
      .then((c) => setRunning4((x) => ({ ...x, seller: { address: c.payTo, name: c.name, cat: c.category || "data-api", chainId: c.chainId } }))).catch(() => {});
    fetch(`${config.agentUrl}/health`).then((r) => r.json()).then((h) => setRunning4((x) => ({ ...x, agent: h.agent ? { address: h.agent, chainId: h.chainId } : null }))).catch(() => {});
  }, [config.agentUrl]);
  const fits = (x) => x && x.address && (x.chainId ? x.chainId === chainId : true) && !(chainId !== 31337 && isPublicTestWallet(x.address));
  useEffect(() => {
    if (fits(running4.agent)) setAgent((a) => a || running4.agent.address);
    if (fits(running4.seller)) setSeller((s) => (s.address ? s : { address: running4.seller.address, name: running4.seller.name, cat: running4.seller.cat }));
  }, [running4, chainId]);

  const testWalletOnRealChain = chainId !== 31337 && (isPublicTestWallet(agent) || isPublicTestWallet(seller.address));
  const valid = account && compiled && compiled.unclear.length === 0 && isAddress(agent) && (useTestToken || isAddress(tokenAddr))
    && (compiled.policy.anyPayee || isAddress(seller.address)) && Number(deposit) > 0 && !testWalletOnRealChain;

  async function create() {
    if (!account) return connectWallet();
    setRunning(true);
    setDone(null);
    const plan = [];
    const log = (label, state = "doing", extra) => {
      const i = plan.findIndex((p) => p.label === label);
      const item = { label, state, ...extra };
      if (i < 0) plan.push(item); else plan[i] = item;
      setSteps([...plan]);
    };
    try {
      await switchChain(chainId);
      let token = useTestToken ? null : getAddress(tokenAddr);
      let owner = account;
      if (useTestToken) {
        log("Create test dollars (tUSD)");
        const t = await deploy(chainId, account, { abi: tokenAbi, bytecode: tokenBytecode, args: [] });
        token = t.address;
        owner = t.from;
        log("Create test dollars (tUSD)", "done", { addr: token });
      }
      log("Create your vault with these rules");
      const v = await deploy(chainId, account, {
        abi: vaultAbi, bytecode: vaultBytecode,
        args: [token, getAddress(agent), toPolicyArgs(compiled), rulesHash(text), rulesUri(text)],
      });
      owner = v.from;
      log("Create your vault with these rules", "done", { addr: v.address });
      const call = (address, abi, functionName, args) => send(chainId, owner, { address, abi, functionName, args });
      const cats = compiled.categories || [];
      for (const c of cats) {
        log(`Allow the “${c}” category`);
        await call(v.address, vaultAbi, "setCategory", [category(c), true]);
        log(`Allow the “${c}” category`, "done");
      }
      if (!compiled.policy.anyPayee && isAddress(seller.address)) {
        const inCat = cats.includes(seller.cat);
        log(`Add ${seller.name} as a ${inCat ? "verified " + seller.cat + " agent" : "allowed agent"}`);
        await call(v.address, vaultAbi, "setPayee", [getAddress(seller.address), !inCat, inCat ? category(seller.cat) : zeroHash]);
        rememberName(seller.address, seller.name);
        log(`Add ${seller.name} as a ${inCat ? "verified " + seller.cat + " agent" : "allowed agent"}`, "done");
      }
      const amount = toRaw(deposit);
      if (useTestToken) {
        log(`Mint $${deposit} of test dollars to you`);
        await call(token, tokenAbi, "mint", [owner, amount]);
        log(`Mint $${deposit} of test dollars to you`, "done");
      }
      log("Let the vault take your deposit");
      await call(token, tokenAbi, "approve", [v.address, amount]);
      log("Let the vault take your deposit", "done");
      log(`Deposit $${deposit} into the vault`);
      await call(v.address, vaultAbi, "deposit", [amount]);
      log(`Deposit $${deposit} into the vault`, "done");
      updateConfig({ chainId, vault: v.address, token, deployBlock: Number(v.block) });
      rememberName(agent, "Research agent");
      setDone({ vault: v.address, token });
      notify("Your vault is live.");
    } catch (e) {
      const last = plan[plan.length - 1];
      if (last) log(last.label, "failed", { error: walletError(e) });
      notify(walletError(e));
    } finally { setRunning(false); }
  }

  const envLines = done && [
    `NETWORK=${chainId === 177 ? "hskMainnet" : chainId === 133 ? "hskTestnet" : "local"}`,
    `VAULT_ADDRESS=${done.vault}`, `TOKEN_ADDRESS=${done.token}`, `HSP_MODE=${useTestToken ? "sim" : "live"}`,
  ].join("\n");

  return (
    <div style={{ maxWidth: 1344, width: "100%", margin: "0 auto" }} className="stack">
      <div className="in" style={{ padding: "8px 8px 0" }}>
        <span className="pill c">Set up</span>
        <h1 style={{ margin: "18px 0 0", fontSize: "clamp(40px, 5vw, 56px)", fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.05 }}>Give your agent<br />an allowance.</h1>
      </div>

      {config.vault && <YourVault runningAgent={running4.agent} runningSeller={running4.seller} />}

      <Section n={config.vault ? "+" : "1"} title={config.vault ? "Or create a new vault: where the money lives" : "Where the money lives"}>
        <div className="row wrap" style={{ gap: 12 }}>
          {NETS.map((n) => (
            <button key={n.id} onClick={() => setChainId(n.id)} className={`tile ${chainId === n.id ? "k" : "c"}`} style={{ flex: "1 1 220px", textAlign: "left", padding: 22 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{n.name}</div><div style={{ fontSize: 13, marginTop: 6 }}>{n.note}</div>
            </button>
          ))}
        </div>
        <div className="row wrap" style={{ marginTop: 16 }}>
          <WalletMenu align="left" />
          {!account && <span style={{ fontSize: 14, fontWeight: 600 }}>Pick any wallet you have installed. It becomes the vault's owner.</span>}
        </div>
        {account && <p style={{ fontWeight: 600 }}>Connected as {short(account)}. You'll be the vault's owner.</p>}
        {chainId === 133 && <p style={{ fontSize: 14 }}>Need gas? Get free testnet HSK at <a href="https://faucet.hsk.xyz" target="_blank" rel="noreferrer">faucet.hsk.xyz</a> for your wallet and your agent's wallet.</p>}
      </Section>

      <Section n="2" title="Your rules">
        <div className="row wrap" style={{ gap: 20, alignItems: "stretch" }}>
          <div className="tile y" style={{ flex: "1 1 460px", minWidth: 0 }}>
            <label htmlFor="r2" className="label" style={{ fontWeight: 600 }}>In your words</label>
            <textarea id="r2" rows={4} className="field" value={text} onChange={(e) => setText(e.target.value)} style={{ marginTop: 12, resize: "none", fontSize: 20, fontWeight: 600, lineHeight: 1.4 }} />
          </div>
          <CompiledCard compiled={compiled} thinking={thinking} style={{ flex: "1 1 420px", minWidth: 0, padding: 28 }} />
        </div>
      </Section>

      <Section n="3" title="Money and agents">
        <div className="row wrap" style={{ gap: 20, alignItems: "stretch" }}>
          <div className="tile c stack" style={{ flex: "1 1 380px", gap: 12 }}>
            <div className="label" style={{ fontWeight: 600 }}>Which dollars</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className={`pill ${useTestToken ? "k" : "w"}`} onClick={() => setUseTestToken(true)}>Test dollars (tUSD)</button>
              <button className={`pill ${!useTestToken ? "k" : "w"}`} onClick={() => setUseTestToken(false)}>A stablecoin I have</button>
            </div>
            {!useTestToken && <Field label="Stablecoin address (the USDC HSP settles in)" value={tokenAddr} onChange={setTokenAddr} placeholder="0x…" bad={tokenAddr && !isAddress(tokenAddr)} />}
            <Field label="How much to put in the vault ($)" value={deposit} onChange={setDeposit} placeholder="50" />
          </div>
          <div className="tile c stack" style={{ flex: "1 1 380px", gap: 12 }}>
            <Field label="Your agent's wallet (from npm run keys)" value={agent} onChange={setAgent} placeholder="0x…" bad={agent && !isAddress(agent)} />
            {testWalletOnRealChain && <div className="pop" style={{ background: "#111", color: "#FFD84D", borderRadius: 16, padding: "12px 14px", fontSize: 13, fontWeight: 700 }}>That's a public test wallet from the local demo. Anyone can use its key, so it can't guard a vault on this network. Use the addresses `npm run keys` printed.</div>}
            {!compiled?.policy.anyPayee && <>
              <Field label="First agent it may pay" value={seller.address} onChange={(v) => setSeller({ ...seller, address: v })} placeholder="0x…" bad={seller.address && !isAddress(seller.address)} />
              <div className="row" style={{ gap: 8 }}>
                <Field label="Its name" value={seller.name} onChange={(v) => setSeller({ ...seller, name: v })} />
                <Field label="Category" value={seller.cat} onChange={(v) => setSeller({ ...seller, cat: v })} />
              </div>
            </>}
          </div>
        </div>
      </Section>

      <Section n="4" title="Create it">
        <div className="tile k" style={{ padding: 28 }}>
          <div className="between wrap">
            <span style={{ fontSize: 16, fontWeight: 500 }}>Your wallet will ask you to sign each step. Nothing else holds your keys.</span>
            <button className="btn y" style={{ minHeight: 58, padding: "0 32px" }} disabled={!valid || running} onClick={create}>{running ? <Spinner /> : null} {running ? "Creating…" : "Create my vault"}</button>
          </div>
          {steps.length > 0 && (
            <div className="stack" style={{ gap: 8, marginTop: 20 }}>
              {steps.map((s) => (
                <div key={s.label} className="row pop" style={{ gap: 12, background: "#262626", borderRadius: 18, padding: "12px 16px" }}>
                  <span className="dot" style={{ width: 32, height: 32, flex: "0 0 32px", boxShadow: "none", background: s.state === "done" ? "#FFD84D" : s.state === "failed" ? "#fff" : "#262626", color: "#111" }}>{s.state === "done" ? "✓" : s.state === "failed" ? "!" : <Spinner />}</span>
                  <span style={{ flex: 1, fontWeight: 600, color: "#fff" }}>{s.label}{s.error ? ` — ${s.error}` : ""}</span>
                  {s.addr && (explorerAddr(chainId, s.addr) ? <a href={explorerAddr(chainId, s.addr)} target="_blank" rel="noreferrer" style={{ color: "#FFD84D", fontWeight: 600 }}>{short(s.addr)}</a> : <span style={{ color: "#FFD84D" }}>{short(s.addr)}</span>)}
                </div>
              ))}
            </div>
          )}
        </div>
        {done && (
          <div className="tile y pop" style={{ marginTop: 20, padding: 32 }}>
            <h2 className="h2">Your vault is live.</h2>
            <p style={{ fontWeight: 500 }}>Paste this into <b>agents/.env</b>, then start the agents:</p>
            <pre style={{ background: "#111", color: "#FFD84D", borderRadius: 20, padding: 20, overflowX: "auto", fontSize: 14 }}>{envLines}</pre>
            <div className="row wrap"><button className="btn k" onClick={() => navigator.clipboard?.writeText(envLines).then(() => notify("Copied."))}>Copy</button><a className="btn w" href="/app">Open dashboard →</a></div>
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({ n, title, children }) {
  return (
    <section className="in" style={{ marginTop: 40 }}>
      <div className="row" style={{ gap: 14, marginBottom: 16 }}>
        <span className="dot" style={{ background: "#FFD84D", boxShadow: "none" }}>{n}</span>
        <h2 className="h2">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, placeholder, bad }) {
  const id = "f" + label.replace(/\W/g, "");
  return (
    <div className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}>
      <label htmlFor={id} style={{ fontSize: 13, fontWeight: 600 }}>{label}</label>
      <input id={id} className="field" value={value} placeholder={placeholder} onChange={(e) => onChange(/^\s*0x/i.test(e.target.value) ? e.target.value.trim() : e.target.value)} style={bad ? { outline: "3px solid #111" } : undefined} />
      {bad && <span style={{ fontSize: 12, fontWeight: 600 }}>That doesn't look like an address.</span>}
    </div>
  );
}

/** Manage an existing vault: which agent wallet it trusts and which agents it may pay. Owner only. */
function YourVault({ runningAgent, runningSeller }) {
  const { config, data, ownerSend, busy, isOwner, account } = useApp();
  const [newAgent, setNewAgent] = useState("");
  const [payee, setPayee] = useState({ address: "", name: "", cat: "data-api" });
  useEffect(() => {
    if (runningAgent?.address && runningAgent.chainId === config.chainId) setNewAgent((a) => a || runningAgent.address);
    if (runningSeller?.address && runningSeller.chainId === config.chainId) setPayee((p) => (p.address ? p : { address: runningSeller.address, name: runningSeller.name, cat: runningSeller.cat }));
  }, [runningAgent, runningSeller, config.chainId]);
  if (!data) return <Section n="✓" title="Your vault"><div className="tile c row"><Spinner /> Reading your vault…</div></Section>;

  const realChain = config.chainId !== 31337;
  const agentIsTest = realChain && isPublicTestWallet(data.agent);
  const agentsDisagree = runningAgent?.address && runningAgent.chainId === config.chainId && runningAgent.address.toLowerCase() !== data.agent.toLowerCase();
  const sellerMissing = runningSeller?.address && runningSeller.chainId === config.chainId && !data.payees.some((p) => p.address.toLowerCase() === runningSeller.address.toLowerCase());
  const canEdit = isOwner;

  async function saveAgent() {
    if (await ownerSend("setAgent", [getAddress(newAgent)], "Your vault now trusts the new agent wallet.")) rememberName(newAgent, "Research agent");
  }
  async function addPayee() {
    // Allowed directly; the category is recorded alongside as a label.
    if (await ownerSend("setPayee", [getAddress(payee.address), true, payee.cat ? category(payee.cat) : zeroHash], `${payee.name || "The agent"} can now be paid.`)) {
      rememberName(payee.address, payee.name);
      setPayee({ address: "", name: "", cat: "data-api" });
    }
  }

  return (
    <section id="vault" className="in" style={{ marginTop: 40 }}>
      <div className="row" style={{ gap: 14, marginBottom: 16 }}>
        <span className="dot" style={{ background: "#FFD84D", boxShadow: "none" }}>✓</span>
        <h2 className="h2">Your vault</h2>
        <span className="pill c">{short(config.vault)}</span>
      </div>
      {!isOwner && <p style={{ fontWeight: 600 }}>{account ? "Only the vault's owner can change these settings." : "Connect the owner's wallet to change these settings."}</p>}
      <div className="row wrap" style={{ gap: 20, alignItems: "stretch" }}>
        <div className={`tile ${agentIsTest || agentsDisagree ? "k" : "c"} stack`} style={{ flex: "1 1 420px", gap: 12 }}>
          <div className="label" style={{ fontWeight: 600 }}>Agent wallet it trusts</div>
          <div style={{ fontSize: 18, fontWeight: 700, wordBreak: "break-all" }}>{data.agent}</div>
          {agentIsTest && <div style={{ color: "#FFD84D", fontWeight: 700, fontSize: 14, lineHeight: 1.5 }}>This is a public test wallet from the local demo. Anyone can use its key, so change it now.</div>}
          {!agentIsTest && agentsDisagree && <div style={{ color: "#FFD84D", fontWeight: 700, fontSize: 14, lineHeight: 1.5 }}>Your running agents use {short(runningAgent.address)}, so their payments would be refused. Change it below.</div>}
          <Field label="New agent wallet" value={newAgent} onChange={setNewAgent} placeholder="0x…" bad={newAgent && !isAddress(newAgent)} />
          <button type="button" className={`btn ${agentIsTest || agentsDisagree ? "y" : "k"}`} disabled={!canEdit || !isAddress(newAgent) || newAgent.toLowerCase() === data.agent.toLowerCase() || (realChain && isPublicTestWallet(newAgent)) || busy === "setAgent"} onClick={saveAgent}>
            {busy === "setAgent" ? <Spinner /> : null} Trust this agent wallet
          </button>
        </div>
        <div className={`tile ${sellerMissing ? "k" : "c"} stack`} style={{ flex: "1 1 420px", gap: 10 }}>
          <div className="label" style={{ fontWeight: 600 }}>Agents it may pay</div>
          {data.policy.anyPayee && <div style={{ fontWeight: 600 }}>Your rules allow paying any agent.</div>}
          {data.payees.map((p) => (
            <div key={p.address} className="row" style={{ gap: 10, background: sellerMissing ? "#262626" : "#fff", borderRadius: 18, padding: "10px 12px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{nameOf(p.address)}{realChain && isPublicTestWallet(p.address) ? " · public test wallet" : ""}</div>
                <div style={{ fontSize: 12, wordBreak: "break-all" }}>{p.address}</div>
              </div>
              <button type="button" className="pill w" style={{ boxShadow: "inset 0 0 0 2px #111" }} disabled={!canEdit || !!busy} onClick={() => ownerSend("setPayee", [p.address, false, zeroHash], "Removed. It can't be paid any more.")}>Remove</button>
            </div>
          ))}
          {data.payees.length === 0 && !data.policy.anyPayee && <div style={{ fontWeight: 600 }}>Nobody yet.</div>}
          {sellerMissing && <div style={{ color: "#FFD84D", fontWeight: 700, fontSize: 14, lineHeight: 1.5 }}>Your running {runningSeller.name} ({short(runningSeller.address)}) isn't on this list yet, so the agent can't pay it. Add it below.</div>}
          <Field label="Add an agent it may pay" value={payee.address} onChange={(v) => setPayee({ ...payee, address: v })} placeholder="0x…" bad={payee.address && !isAddress(payee.address)} />
          <div className="row" style={{ gap: 8 }}>
            <Field label="Its name" value={payee.name} onChange={(v) => setPayee({ ...payee, name: v })} />
            <Field label="Category" value={payee.cat} onChange={(v) => setPayee({ ...payee, cat: v })} />
          </div>
          <button type="button" className={`btn ${sellerMissing ? "y" : "k"}`} disabled={!canEdit || !isAddress(payee.address) || (realChain && isPublicTestWallet(payee.address)) || busy === "setPayee"} onClick={addPayee}>
            {busy === "setPayee" ? <Spinner /> : null} Allow this agent
          </button>
        </div>
      </div>
    </section>
  );
}
