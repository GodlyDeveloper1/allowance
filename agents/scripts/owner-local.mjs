// LOCAL ONLY: act as the vault owner from the terminal (the web app does this through your browser wallet).
//   npm run local:approve        → approves the newest request that's waiting
//   npm run local:approve -- 3   → approves request #3
//   npm run local:deny           → denies the newest request that's waiting
import { createPublicClient, createWalletClient, http, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chains } from "../src/config.js";
import vaultArt from "../src/abi/AllowanceVault.json" with { type: "json" };

const [action, idArg] = process.argv.slice(2);
if (!["approve", "deny"].includes(action)) { console.log("Use: npm run local:approve  or  npm run local:deny"); process.exit(1); }
if (!process.env.VAULT_ADDRESS || !process.env.OWNER_KEY) { console.log("No local vault yet. Start the demo first with: npm run local"); process.exit(1); }

const chain = chains.local;
const pub = createPublicClient({ chain, transport: http() });
const owner = createWalletClient({ account: privateKeyToAccount(process.env.OWNER_KEY), chain, transport: http() });
const vault = process.env.VAULT_ADDRESS;
const read = (functionName, args = []) => pub.readContract({ address: vault, abi: vaultArt.abi, functionName, args });
const STATUS = ["none", "waiting", "approved", "denied", "approved and paid"];
const usd = (x) => `$${Number(formatUnits(x, 6)).toFixed(2)}`;

let count;
try { count = await read("requestCount"); }
catch { console.log("Can't reach the local chain. Is `npm run local` still running in the other Terminal?"); process.exit(1); }

const now = BigInt(Math.floor(Date.now() / 1000));
const info = async (id) => {
  const [payee, amount, expiresAt, , status] = await read("requests", [id]);
  return { id, payee, amount, expired: expiresAt <= now, status: Number(status) };
};

let target;
if (idArg) {
  const id = BigInt(idArg);
  if (id < 1n || id > count) {
    console.log(count === 0n
      ? "The agent hasn't asked you anything yet. Press “Run research agent” and wait for the black “Needs your OK” card (it comes after $9 of payments)."
      : `There's no request #${id}. The latest one is #${count}.`);
    process.exit(1);
  }
  target = await info(id);
} else {
  for (let id = count; id >= 1n; id--) { const r = await info(id); if (r.status === 1 && !r.expired) { target = r; break; } }
  if (!target) {
    console.log(count === 0n
      ? "The agent hasn't asked you anything yet. Press “Run research agent” and wait for the black “Needs your OK” card (it comes after $9 of payments)."
      : "Nothing is waiting for you right now. Every request has already been decided.");
    process.exit(1);
  }
}

if (target.status !== 1) { console.log(`Request #${target.id} was already ${STATUS[target.status]}. Nothing to do.`); process.exit(1); }
if (target.expired) { console.log(`Request #${target.id} expired (requests stay open for an hour). Run the agent again to get a fresh one.`); process.exit(1); }

try {
  const hash = await owner.writeContract({ address: vault, abi: vaultArt.abi, functionName: action, args: [target.id] });
  await pub.waitForTransactionReceipt({ hash });
  console.log(`${action === "approve" ? "✓ Approved" : "✕ Denied"} request #${target.id}: ${usd(target.amount)}. ${action === "approve" ? "The agent is paying now." : "Nothing moved."}`);
} catch (e) {
  console.log(`Couldn't ${action} request #${target.id}: ${e.shortMessage || e.message}`);
  process.exit(1);
}
