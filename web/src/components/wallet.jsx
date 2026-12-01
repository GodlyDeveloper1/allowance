import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../App.jsx";
import { listWallets, chosenWalletId, onWalletsChanged, refreshWallets } from "../lib/wallet.js";
import { short } from "../lib/format.js";
import { Spinner } from "./bits.jsx";

const GET = [
  { name: "MetaMask", url: "https://metamask.io/download/" },
  { name: "OKX Wallet", url: "https://www.okx.com/web3" },
  { name: "Rabby", url: "https://rabby.io" },
];

export function useWallets() {
  const [list, setList] = useState(listWallets);
  useEffect(() => {
    const off = onWalletsChanged(() => setList(listWallets()));
    refreshWallets();
    const t = setTimeout(() => setList(listWallets()), 300); // late announcers
    return () => { off(); clearTimeout(t); };
  }, []);
  return list;
}

function WalletIcon({ w }) {
  if (w.icon) return <img src={w.icon} alt="" width="36" height="36" style={{ borderRadius: 12, background: "#fff", flex: "0 0 36px" }} />;
  return <span style={{ width: 36, height: 36, borderRadius: 12, background: "#FFD84D", color: "#111", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, flex: "0 0 36px" }}>{w.name.slice(0, 1)}</span>;
}

/** The list of installed wallets. Used inside the dropdown and the pop-up. */
export function WalletList({ onPicked }) {
  const { connectWallet, connecting, walletErr } = useApp();
  const wallets = useWallets();
  const last = chosenWalletId();
  const [trying, setTrying] = useState(null);
  async function pickIt(id) {
    setTrying(id);
    const err = await connectWallet(id);
    setTrying(null);
    if (!err) onPicked?.();
  }
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: "#fff", padding: "6px 10px 8px" }}>{wallets.length ? "Choose a wallet" : "No wallet found in this browser"}</div>
      {wallets.map((w) => (
        <button key={w.id} type="button" onClick={() => pickIt(w.id)} disabled={connecting}
          className="row" style={{ gap: 12, width: "100%", textAlign: "left", background: "#262626", color: "#fff", borderRadius: 18, padding: "10px 12px", minHeight: 56 }}>
          <WalletIcon w={w} />
          <span style={{ flex: 1, fontWeight: 600, fontSize: 15 }}>{w.name}</span>
          {trying === w.id ? <Spinner /> : w.id === last ? <span className="pill y" style={{ padding: "4px 10px", fontSize: 11 }}>Last used</span> : <span style={{ fontSize: 12, color: "#FFD84D" }}>Installed</span>}
        </button>
      ))}
      {wallets.length === 0 && GET.map((g) => (
        <a key={g.name} href={g.url} target="_blank" rel="noreferrer" className="row" style={{ gap: 12, background: "#262626", color: "#fff", borderRadius: 18, padding: "10px 12px", minHeight: 56, textDecoration: "none" }}>
          <WalletIcon w={g} /><span style={{ flex: 1, fontWeight: 600 }}>Get {g.name}</span><span style={{ color: "#FFD84D" }}>↗</span>
        </a>
      ))}
      {trying && <div style={{ fontSize: 12, color: "#fff", padding: "4px 10px" }}>Answer the request in your wallet. If nothing opened, click its icon in your browser toolbar.</div>}
      {walletErr && !trying && <div className="pop" style={{ background: "#FFD84D", color: "#111", borderRadius: 14, padding: "10px 12px", fontSize: 13, fontWeight: 700 }}>{walletErr}</div>}
    </div>
  );
}

/** Connect button with a dropdown of wallets; once connected, shows the address with switch/disconnect. */
export function WalletMenu({ align = "right" }) {
  const { account, disconnectWallet, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const ref = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null);
  // The menu is drawn on top of the whole page (a portal), placed under the button,
  // so animated sections below can't cover it.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const w = Math.min(320, innerWidth - 24);
      let left = align === "right" ? r.right - w : r.left;
      left = Math.max(12, Math.min(left, innerWidth - w - 12));
      setPos({ top: r.bottom + 10, left, width: w });
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => { removeEventListener("resize", place); removeEventListener("scroll", place, true); };
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!ref.current?.contains(e.target) && !menuRef.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  useEffect(() => { if (!open) setSwitching(false); }, [open]);

  const name = listWallets().find((w) => w.id === chosenWalletId())?.name;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="btn k" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {account ? <><span className="live" style={{ color: "#FFD84D" }} /> {short(account)}</> : "Connect wallet"}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} role="menu" className="pop" style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width, zIndex: 70, background: "#111", borderRadius: 26, padding: 10, maxHeight: `calc(100vh - ${pos.top + 16}px)`, overflowY: "auto", transformOrigin: align === "right" ? "top right" : "top left" }}>
          {!account || switching ? <WalletList onPicked={() => setOpen(false)} /> : (
            <div className="stack" style={{ gap: 6 }}>
              <div style={{ color: "#fff", padding: "8px 10px" }}>
                <div style={{ fontSize: 12 }}>Connected{name ? ` with ${name}` : ""}</div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4, wordBreak: "break-all" }}>{account}</div>
              </div>
              <MenuRow onClick={() => navigator.clipboard?.writeText(account).then(() => { notify("Address copied."); setOpen(false); })}>Copy address</MenuRow>
              <MenuRow onClick={() => setSwitching(true)}>Switch wallet</MenuRow>
              <MenuRow onClick={async () => { await disconnectWallet(); setOpen(false); }}>Disconnect</MenuRow>
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

const MenuRow = ({ children, onClick }) => (
  <button type="button" role="menuitem" onClick={onClick} style={{ width: "100%", textAlign: "left", background: "#262626", color: "#fff", borderRadius: 16, padding: "14px 14px", fontWeight: 600, fontSize: 14 }}>{children}</button>
);

/** Centered pop-up version, opened when another button needs a wallet first. */
export function WalletPicker({ onClose }) {
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Choose a wallet" onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      style={{ position: "fixed", inset: 0, background: "rgba(17,17,17,.55)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="pop" style={{ width: 360, maxWidth: "100%", background: "#111", borderRadius: 30, padding: 12 }}>
        <div className="between" style={{ padding: "6px 6px 4px 10px" }}>
          <span style={{ color: "#FFD84D", fontWeight: 800, fontSize: 18 }}>Connect a wallet</span>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: "#262626", color: "#fff", width: 40, height: 40, borderRadius: 14, fontSize: 18 }}>×</button>
        </div>
        <WalletList onPicked={onClose} />
      </div>
    </div>
  );
}
