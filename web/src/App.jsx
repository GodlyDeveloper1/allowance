import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { connect, disconnect, provider, send, shortErr, walletError, chosenWalletId, listWallets } from "./lib/wallet.js";
import { readVault, vaultAbi } from "./lib/vault.js";
import { loadConfig, saveConfig, subscribe } from "./lib/agent.js";
import { rememberName } from "./lib/format.js";
import { LockIcon, Toast } from "./components/bits.jsx";
import { WalletPicker } from "./components/wallet.jsx";
import Landing from "./pages/Landing.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Rules from "./pages/Rules.jsx";
import Setup from "./pages/Setup.jsx";
import Activity from "./pages/Activity.jsx";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const ROUTES = ["/", "/app", "/rules", "/setup", "/activity"];

/** Moves to a page without reloading (normal URLs like /app, no "#/"). */
export function navigate(to) {
  const url = new URL(to, location.origin);
  if (url.pathname + url.search + url.hash === location.pathname + location.search + location.hash) return;
  history.pushState(null, "", url.pathname + url.search + url.hash);
  dispatchEvent(new PopStateEvent("popstate"));
}

function useRoute() {
  const get = () => (ROUTES.includes(location.pathname.replace(/\/+$/, "") || "/") ? location.pathname.replace(/\/+$/, "") || "/" : "/");
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const scroll = () => {
      const id = location.hash.slice(1);
      // Wait a frame so the page is on screen before scrolling to a section like #how.
      if (id) {
        let tries = 0;
        const go = () => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); else if (tries++ < 30) requestAnimationFrame(go); };
        requestAnimationFrame(go);
      }
      else window.scrollTo({ top: 0 });
    };
    const onPop = () => { setRoute(get()); scroll(); };
    // Same-site links become in-app navigation instead of full page loads.
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.getAttribute("href"), location.href);
      if (url.origin !== location.origin) return;
      e.preventDefault();
      if (url.pathname === location.pathname && url.hash) { history.pushState(null, "", url.hash); scroll(); return; }
      navigate(url.pathname + (url.pathname === location.pathname ? location.search : url.search) + url.hash);
    };
    if (location.pathname !== "/" && !ROUTES.includes(location.pathname.replace(/\/+$/, ""))) history.replaceState(null, "", "/" + location.search);
    // Old links like /#/app from before still work.
    if (location.hash.startsWith("#/")) { history.replaceState(null, "", location.hash.slice(1) + location.search); setRoute(get()); }
    scroll();
    addEventListener("popstate", onPop);
    document.addEventListener("click", onClick);
    return () => { removeEventListener("popstate", onPop); document.removeEventListener("click", onClick); };
  }, []);
  return route;
}

export default function App() {
  const route = useRoute();
  const [config, setConfig] = useState(loadConfig);
  const [account, setAccount] = useState(null);
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState(null);
  const [events, setEvents] = useState([]);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(null);

  const notify = useCallback((m) => { setToast(m); clearTimeout(window.__t); window.__t = setTimeout(() => setToast(null), 4200); }, []);
  const updateConfig = useCallback((patch) => setConfig(saveConfig(patch)), []);

  // Wallet: reconnect quietly to the wallet the person picked last time; otherwise wait for them to choose.
  const [walletId, setWalletId] = useState(chosenWalletId);
  const [walletErr, setWalletErr] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    if (!walletId) return;
    let p, on;
    const bind = () => {
      p = provider();
      if (!p) return;
      p.request({ method: "eth_accounts" }).then(([a]) => a && setAccount(a)).catch(() => {}); // only ever logs in; the wallet's own event logs out
      on = ([a]) => setAccount(a || null);
      p.on?.("accountsChanged", on);
    };
    const t = setTimeout(bind, 150); // give wallets a moment to announce themselves
    return () => { clearTimeout(t); p?.removeListener?.("accountsChanged", on); };
  }, [walletId]);

  /** Connect a wallet. With no id and no remembered choice, opens the wallet picker instead. */
  const connectWallet = useCallback(async (id) => {
    if (!id && !chosenWalletId() && listWallets().length !== 1) { setWalletErr(null); setPickerOpen(true); return "picker"; }
    setWalletErr(null);
    setConnecting(true);
    try {
      const a = await connect(id || chosenWalletId() || listWallets()[0]?.id);
      setAccount(a);
      setWalletId(chosenWalletId());
      return null;
    } catch (e) { const m = e.message || walletError(e); setWalletErr(m); return m; }
    finally { setConnecting(false); }
  }, []);
  const disconnectWallet = useCallback(async () => {
    await disconnect();
    setAccount(null);
    setWalletId(null);
    notify("Wallet disconnected.");
  }, [notify]);

  // Live vault data from the chain
  const refresh = useCallback(async () => {
    if (!config.vault) return;
    try { setData(await readVault(config.chainId, config.vault, config.deployBlock || 0)); setLoadErr(null); }
    catch (e) { setLoadErr(shortErr(e)); }
  }, [config.vault, config.chainId, config.deployBlock]);
  useEffect(() => {
    if (!config.vault) return;
    refresh();
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [refresh, config.vault]);

  // Live agent events (names, progress)
  useEffect(() => subscribe(config.agentUrl, (ev) => {
    if (ev.type === "terms") rememberName(ev.pay_to, ev.seller);
    setEvents((xs) => (xs.some((x) => x.at === ev.at && x.type === ev.type) ? xs : [...xs.slice(-80), ev]));
    if (["released", "asked", "blocked", "paid", "denied"].includes(ev.type)) refresh();
  }), [config.agentUrl, refresh]);

  /** Owner-only contract call through the browser wallet. */
  const ownerSend = useCallback(async (functionName, args, done) => {
    if (!account) { await connectWallet(); return; }
    setBusy(functionName);
    try {
      await send(config.chainId, account, { address: config.vault, abi: vaultAbi, functionName, args });
      notify(done);
      await refresh();
      return true;
    } catch (e) { notify(walletError(e)); return false; }
    finally { setBusy(null); }
  }, [account, config.chainId, config.vault, connectWallet, notify, refresh]);

  const isOwner = !!(account && data?.owner && account.toLowerCase() === data.owner.toLowerCase());
  const value = useMemo(() => ({ route, config, updateConfig, account, connectWallet, disconnectWallet, walletErr, connecting, data, loadErr, refresh, events, notify, ownerSend, busy, isOwner }),
    [route, config, updateConfig, account, connectWallet, disconnectWallet, walletErr, connecting, data, loadErr, refresh, events, notify, ownerSend, busy, isOwner]);

  const page = route === "/" ? null : route;
  return (
    <Ctx.Provider value={value}>
      {page === null ? <Landing /> : (
        <div className="app">
          <Side route={route} />
          <main className="content">
            {route === "/app" && <Dashboard />}
            {route === "/rules" && <Rules />}
            {route === "/setup" && <Setup />}
            {route === "/activity" && <Activity />}
          </main>
        </div>
      )}
      {pickerOpen && !account && <WalletPicker onClose={() => setPickerOpen(false)} />}
      <Toast msg={toast} />
    </Ctx.Provider>
  );
}

function Side({ route }) {
  const item = (href, label, icon) => (
    <a href={href} aria-label={label} title={label} className={route === href ? "on" : ""}>{icon}</a>
  );
  const s = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", "aria-hidden": true };
  return (
    <nav className="side" aria-label="Main">
      <a href="/" className="brand" aria-label="Allowance home" style={{ background: "#fff", color: "#111", marginBottom: 24 }}><LockIcon size={24} /></a>
      {item("/app", "Overview", <svg {...s}><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></svg>)}
      {item("/rules", "Rules", <svg {...s}><path d="M4 6h16M4 12h10M4 18h7" /></svg>)}
      {item("/activity", "Agent activity", <svg {...s}><path d="M7 7h13l-3-3M17 17H4l3 3" /></svg>)}
      {item("/setup", "Set up", <svg {...s}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>)}
    </nav>
  );
}
