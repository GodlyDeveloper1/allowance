// LOCAL ONLY: deploys the test token + vault to a local Hardhat node using Hardhat's
// public test accounts, and writes .env.local. Real deployments go through the browser wallet.
import { writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseUnits, keccak256, stringToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chains } from "../src/config.js";
import vaultArt from "../src/abi/AllowanceVault.json" with { type: "json" };
import tokenArt from "../src/abi/TestUSD3009.json" with { type: "json" };

const K = { // Hardhat's well-known test keys (public, local chain only)
  owner: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  agent: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  seller: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  gateway: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
};
const chain = chains.local;
const pub = createPublicClient({ chain, transport: http() });
const owner = createWalletClient({ account: privateKeyToAccount(K.owner), chain, transport: http() });
const usd = (n) => parseUnits(String(n), 6);
const wait = (hash) => pub.waitForTransactionReceipt({ hash });

const tokenTx = await owner.deployContract({ abi: tokenArt.abi, bytecode: tokenArt.bytecode });
const token = (await wait(tokenTx)).contractAddress;
const rules = "Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10.";
const policy = { dailyCap: usd(20), perPaymentCap: usd(2), approvalThreshold: usd(10), expiresAt: 0n, anyPayee: false };
const vaultTx = await owner.deployContract({
  abi: vaultArt.abi, bytecode: vaultArt.bytecode,
  args: [token, privateKeyToAccount(K.agent).address, policy, keccak256(stringToHex(rules)), "data:text/plain," + encodeURIComponent(rules)],
});
const vault = (await wait(vaultTx)).contractAddress;
const DATA_API = keccak256(stringToHex("data-api"));
const w = (address, abi, functionName, args) => owner.writeContract({ address, abi, functionName, args }).then(wait);
await w(vault, vaultArt.abi, "setCategory", [DATA_API, true]);
await w(vault, vaultArt.abi, "setPayee", [privateKeyToAccount(K.seller).address, false, DATA_API]);
await w(token, tokenArt.abi, "mint", [owner.account.address, usd(50)]);
await w(token, tokenArt.abi, "approve", [vault, usd(50)]);
await w(vault, vaultArt.abi, "deposit", [usd(50)]);

writeFileSync(new URL("../.env.local", import.meta.url), [
  "NETWORK=local", `VAULT_ADDRESS=${vault}`, `TOKEN_ADDRESS=${token}`,
  `AGENT_KEY=${K.agent}`, `SELLER_KEY=${K.seller}`, `GATEWAY_KEY=${K.gateway}`, `OWNER_KEY=${K.owner}`, "HSP_MODE=sim", "",
].join("\n"));
console.log(JSON.stringify({ token, vault }, null, 2));
