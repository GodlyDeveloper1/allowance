// Starts the HSP simulator (sim mode only), the data agent and the payment agent together.
// Ctrl+C stops all of them.
import { spawn } from "node:child_process";
import "dotenv/config";

import { createServer } from "node:net";

// Friendly checks before starting anything.
if (!process.env.AGENT_KEY || !process.env.SELLER_KEY) {
  console.log("\nThe agents don't have wallets yet. Run these first:\n  cp .env.example .env\n  npm run keys\n");
  process.exit(1);
}
const sim = (process.env.HSP_MODE || "sim") === "sim" && process.env.VAULT_ADDRESS;
const free = (port) => new Promise((ok) => { const s = createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true))); s.listen(port); });
const busy = [];
for (const port of [Number(process.env.PAYMENT_AGENT_PORT || 4001), Number(process.env.DATA_AGENT_PORT || 4002), ...(sim ? [4100] : [])]) if (!(await free(port))) busy.push(port);
if (busy.length) {
  console.log(`\nPort ${busy.join(", ")} is still in use by an earlier run. Press Ctrl+C in the other Terminal window running the agents, or stop them with:\n  for p in ${busy.join(" ")}; do lsof -ti tcp:$p | xargs kill; done\n`);
  process.exit(1);
}
const kids = [];
const run = (name, file) => {
  const p = spawn(process.execPath, [file], { env: process.env });
  const tag = (d) => process.stdout.write(d.toString().split("\n").filter(Boolean).map((l) => `[${name}] ${l.replace(/^\[[^\]]+\]\s*/, "")}\n`).join(""));
  p.stdout.on("data", tag);
  p.stderr.on("data", tag);
  p.on("exit", (c) => console.log(`[${name}] stopped (${c})`));
  kids.push(p);
  return p;
};
const ready = async (url, seconds) => {
  for (let i = 0; i < seconds * 2; i++) {
    try { if ((await fetch(url)).ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};

if (sim) {
  run("hsp-sim", "src/hsp/sim-server.js");
  // On a real network the simulator first reads the token over the internet: wait for it.
  if (!(await ready("http://127.0.0.1:" + (process.env.HSP_SIM_PORT || 4100) + "/health", 90))) {
    console.log("[start] The HSP simulator didn't start. Check the lines above for the reason.");
  }
}
run("data", "src/data-agent.js");
await ready("http://127.0.0.1:" + (process.env.DATA_AGENT_PORT || 4002) + "/.well-known/agent-card.json", 30);
run("pay", "src/payment-agent.js");

process.on("SIGINT", () => { kids.forEach((k) => k.kill()); process.exit(0); });
