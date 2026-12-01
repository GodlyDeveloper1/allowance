// Talks to the Payment Agent service (agents/src/payment-agent.js).
import { compileRules } from "./compile.js";

const KEY = "allowance:config";
export function loadConfig() {
  const q = new URLSearchParams(location.search);
  let c = {};
  try { c = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  if (q.get("vault")) c.vault = q.get("vault");
  if (q.get("chain")) c.chainId = Number(q.get("chain"));
  if (q.get("vault")) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} } // a shared link sticks
  const v = import.meta.env.VITE_VAULT_ADDRESS;
  return { chainId: Number(import.meta.env.VITE_CHAIN_ID || 177), agentUrl: import.meta.env.VITE_AGENT_URL || "http://localhost:4001", ...(v ? { vault: v } : {}), ...c };
}
export function saveConfig(patch) {
  const next = { ...loadConfig(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  return next;
}

const j = async (res) => {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Agent replied ${res.status}`);
  return body;
};

export const agentState = (url) => fetch(`${url}/state`).then(j);
export const runAgent = (url, count, query) =>
  fetch(`${url}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ count, query }) }).then(j);

export function subscribe(url, onEvent) {
  let es;
  try {
    es = new EventSource(`${url}/events`);
    es.onmessage = (m) => { try { onEvent(JSON.parse(m.data)); } catch {} };
  } catch {}
  return () => es?.close();
}

/** AI compiler on the agent service; falls back to the in-browser parser. */
export async function compile(url, text) {
  try {
    const res = await fetch(`${url}/compile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    if (res.ok) return await res.json();
  } catch {}
  return compileRules(text);
}
