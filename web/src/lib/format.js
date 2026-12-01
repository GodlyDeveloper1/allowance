import { formatUnits, parseUnits } from "viem";

export const DECIMALS = 6;
export const toRaw = (usd) => parseUnits(String(usd), DECIMALS);
export const toUsd = (raw) => Number(formatUnits(BigInt(raw ?? 0), DECIMALS));
export const money = (raw) => "$" + toUsd(raw).toFixed(2);
export const usd = (n) => "$" + Number(n).toFixed(2);
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

export function ago(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - Number(ts)));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function resetsIn() {
  const now = Date.now();
  const next = Math.ceil(now / 86400000) * 86400000;
  const m = Math.floor((next - now) / 60000);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// Names for addresses: learned from agent cards and the payment agent's live feed.
const NAMES_KEY = "allowance:names";
export function names() {
  try { return JSON.parse(localStorage.getItem(NAMES_KEY) || "{}"); } catch { return {}; }
}
export function rememberName(address, name) {
  if (!address || !name) return;
  try {
    const n = names();
    n[address.toLowerCase()] = name;
    localStorage.setItem(NAMES_KEY, JSON.stringify(n));
  } catch {}
}
export const nameOf = (address) => names()[address?.toLowerCase()] || short(address);

// Hardhat's built-in test wallets: their private keys are public, so they must never guard real money.
export const PUBLIC_TEST_WALLETS = [
  "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266", "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
  "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc", "0x90f79bf6eb2c4f870365e785982e1f101e93b906",
  "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65", "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc",
];
export const isPublicTestWallet = (a) => !!a && PUBLIC_TEST_WALLETS.includes(a.toLowerCase());
