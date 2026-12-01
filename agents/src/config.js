import "dotenv/config";
import { defineChain } from "viem";

export const chains = {
  local: defineChain({ id: 31337, name: "Local", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } } }),
  hskTestnet: defineChain({
    id: 133, name: "HSK Chain Testnet", nativeCurrency: { name: "HSK", symbol: "HSK", decimals: 18 },
    rpcUrls: { default: { http: ["https://testnet.hsk.xyz"] } },
    blockExplorers: { default: { name: "HSK testnet explorer", url: "https://testnet-explorer.hsk.xyz" } },
  }),
  hskMainnet: defineChain({
    id: 177, name: "HSK Chain", nativeCurrency: { name: "HSK", symbol: "HSK", decimals: 18 },
    rpcUrls: { default: { http: ["https://mainnet.hsk.xyz"] } },
    blockExplorers: { default: { name: "Blockscout", url: "https://hashkey.blockscout.com" } },
  }),
};

const env = process.env;
const req = (k) => {
  if (!env[k]) throw new Error(`Missing ${k} in .env (see .env.example)`);
  return env[k];
};

export const config = {
  network: env.NETWORK || "hskTestnet",
  get chain() { return chains[this.network]; },
  rpcUrl: env.RPC_URL, // optional override
  vault: () => req("VAULT_ADDRESS"),
  token: () => req("TOKEN_ADDRESS"),
  agentKey: () => req("AGENT_KEY"), // the agent's hot wallet: holds only what the vault releases
  sellerKey: () => req("SELLER_KEY"), // the data agent's wallet (only receives)
  hspMode: env.HSP_MODE || "sim", // "sim" until HSP allowlists our IP, then "live"
  hspMcpUrl: env.HSP_MCP_URL || "https://mcp-qa.hashkeymerchant.com/",
  merchantName: env.MERCHANT_NAME || "Allowance", // HSP team attribution label — same at create and query
  paymentPort: Number(env.PAYMENT_AGENT_PORT || 4001),
  dataPort: Number(env.DATA_AGENT_PORT || 4002),
  dataAgentUrl: env.DATA_AGENT_URL || `http://127.0.0.1:${env.DATA_AGENT_PORT || 4002}`,
  pollMs: Number(env.HSP_POLL_MS || (env.HSP_MODE === "live" ? 15000 : 1000)),
};
