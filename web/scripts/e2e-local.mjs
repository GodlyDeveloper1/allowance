// LOCAL TEST ONLY: replays the Setup screen's steps with Hardhat's public test keys
// (instead of a browser wallet), then reads the vault back exactly like the dashboard does.
import { createWalletClient, createPublicClient, http, keccak256, stringToHex, zeroHash } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { localChain } from "../src/lib/chains.js";
import { compileRules } from "../src/lib/compile.js";
import { vaultAbi, vaultBytecode, tokenAbi, tokenBytecode, category, readVault } from "../src/lib/vault.js";
import { toRaw } from "../src/lib/format.js";
import { writeFileSync } from "node:fs";

globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const owner = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const agent = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const seller = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const pub = createPublicClient({ chain: localChain, transport: http() });
const w = createWalletClient({ account: owner, chain: localChain, transport: http() });
const wait = async (hash) => { const r = await pub.waitForTransactionReceipt({ hash }); if (r.status !== "success") throw new Error("reverted " + hash); return r; };

const text = "Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10. Stop on 31 December.";
const c = compileRules(text);
const policy = { dailyCap: toRaw(c.policy.dailyCap), perPaymentCap: toRaw(c.policy.perPaymentCap), approvalThreshold: toRaw(c.policy.approvalThreshold), expiresAt: BigInt(c.policy.expiresAt), anyPayee: c.policy.anyPayee };
const token = (await wait(await w.deployContract({ abi: tokenAbi, bytecode: tokenBytecode }))).contractAddress;
const vr = await wait(await w.deployContract({ abi: vaultAbi, bytecode: vaultBytecode, args: [token, agent.address, policy, keccak256(stringToHex(text)), "data:text/plain," + encodeURIComponent(text)] }));
const vault = vr.contractAddress;
const call = async (address, abi, functionName, args) => wait(await w.writeContract({ address, abi, functionName, args }));
for (const cat of c.categories) await call(vault, vaultAbi, "setCategory", [category(cat), true]);
await call(vault, vaultAbi, "setPayee", [seller.address, false, category("data-api")]);
await call(token, tokenAbi, "mint", [owner.address, toRaw(50)]);
await call(token, tokenAbi, "approve", [vault, toRaw(50)]);
await call(vault, vaultAbi, "deposit", [toRaw(50)]);
writeFileSync(new URL("../../agents/.env.local", import.meta.url), [
  "NETWORK=local", `VAULT_ADDRESS=${vault}`, `TOKEN_ADDRESS=${token}`, `AGENT_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d`,
  "SELLER_KEY=0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "GATEWAY_KEY=0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "OWNER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "HSP_MODE=sim", "",
].join("\n"));
console.log(JSON.stringify({ vault, token, block: String(vr.blockNumber) }));

if (false) {
  const d = await readVault(31337, process.argv[3], 0n);
  console.log(JSON.stringify(d, (k, v) => (typeof v === "bigint" ? v.toString() : v), 1).slice(0, 3000));
}
