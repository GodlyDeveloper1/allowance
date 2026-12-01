// One command for the full local demo: starts a private chain, deploys the vault,
// starts the HSP simulator + both agents, and prints the page to open.
// Uses Hardhat's public test accounts on a chain that only exists on this computer.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const agentsDir = join(here, "..");
const contractsDir = join(agentsDir, "..", "contracts");
const kids = [];
const stopAll = () => { for (const k of kids) try { k.kill(); } catch {} };
process.on("SIGINT", () => { console.log("\nStopping everything…"); stopAll(); process.exit(0); });
process.on("exit", stopAll);

const free = (port) => new Promise((ok) => {
  const s = createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true)));
  s.listen(port);
});

async function rpcUp() {
  try {
    const r = await fetch("http://127.0.0.1:8545", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
    return (await r.json()).result === "0x7a69";
  } catch { return false; }
}

// 1. Nothing left over from an earlier run?
const busy = [];
for (const [port, what] of [[4001, "payment agent"], [4002, "data agent"], [4100, "HSP simulator"]]) if (!(await free(port))) busy.push(`${port} (${what})`);
if (busy.length) {
  console.log(`\nSomething from an earlier run is still using port ${busy.join(", ")}.`);
  console.log("Close the other Terminal window that is running the agents (or press Ctrl+C in it), then run this again.");
  console.log("Or stop them all with:  for p in 4001 4002 4100; do lsof -ti tcp:$p | xargs kill; done\n");
  process.exit(1);
}

// 2. Local chain (reuse one if it's already running).
if (await rpcUp()) {
  console.log("✓ Local chain already running on :8545");
} else {
  if (!(await free(8545))) { console.log("Port 8545 is busy with something that isn't a local Hardhat chain. Close it and try again."); process.exit(1); }
  console.log("… Starting a local chain (first time can take a minute while Hardhat sets up)");
  const node = spawn("npx", ["hardhat", "node"], { cwd: contractsDir, env: { ...process.env, INTERVAL: "1" }, shell: process.platform === "win32" });
  kids.push(node);
  let out = "";
  node.stdout.on("data", (d) => { out += d; });
  node.stderr.on("data", (d) => { out += d; });
  node.on("exit", (c) => { if (c) { console.log(`\nThe local chain stopped (${c}). Its output:\n${out.slice(-2000)}`); process.exit(1); } });
  const until = Date.now() + 120_000;
  while (!(await rpcUp())) {
    if (Date.now() > until) { console.log("The local chain didn't start in time. Did you run `npm install` in the contracts folder?\n" + out.slice(-1500)); process.exit(1); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log("✓ Local chain running on :8545");
}

// 3. Deploy the vault.
const deployed = await new Promise((ok, fail) => {
  const d = spawn(process.execPath, [join(here, "deploy-local.mjs")], { cwd: agentsDir });
  let out = "";
  d.stdout.on("data", (x) => (out += x));
  d.stderr.on("data", (x) => (out += x));
  d.on("exit", (c) => (c ? fail(new Error(out.slice(-1500))) : ok(JSON.parse(out.slice(out.indexOf("{"))))));
}).catch((e) => { console.log("Deploy failed:\n" + e.message); process.exit(1); });
console.log(`✓ Vault deployed at ${deployed.vault} with $50 of test dollars`);

// 4. Start the simulator and both agents with the local settings.
const env = { ...process.env, DOTENV_CONFIG_PATH: join(agentsDir, ".env.local") };
const start = spawn(process.execPath, [join(here, "start-all.mjs")], { cwd: agentsDir, env, stdio: ["ignore", "pipe", "pipe"] });
kids.push(start);
let shown = false;
const show = (d) => {
  process.stdout.write(d);
  if (!shown && /payment-agent\] on :4001|\[pay\] on :4001/.test(String(d))) {
    shown = true;
    console.log(`
────────────────────────────────────────────────────────────
 Ready. In another Terminal:  cd ../web && npm run dev
 Then open:  http://localhost:5173/app?vault=${deployed.vault}&chain=31337
 Press "Run research agent". When "Needs your OK" appears:
   npm run local:approve     (or  npm run local:deny)
 Ctrl+C here stops everything.
────────────────────────────────────────────────────────────`);
  }
};
start.stdout.on("data", show);
start.stderr.on("data", show);
