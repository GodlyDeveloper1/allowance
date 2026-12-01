import { defineChain } from "viem";

export const hskTestnet = defineChain({
  id: 133,
  name: "HSK Chain Testnet",
  nativeCurrency: { name: "HSK", symbol: "HSK", decimals: 18 },
  rpcUrls: { default: { http: ["https://testnet.hsk.xyz"] } },
  blockExplorers: { default: { name: "HSK testnet explorer", url: "https://testnet-explorer.hsk.xyz" } },
  testnet: true,
});

export const hskMainnet = defineChain({
  id: 177,
  name: "HSK Chain",
  nativeCurrency: { name: "HSK", symbol: "HSK", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet.hsk.xyz"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://hashkey.blockscout.com" } },
});

export const localChain = defineChain({
  id: 31337,
  name: "Local",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
});

export const CHAINS = { 133: hskTestnet, 177: hskMainnet, 31337: localChain };

export const explorerTx = (chainId, hash) => {
  const base = CHAINS[chainId]?.blockExplorers?.default?.url;
  return base && hash ? `${base}/tx/${hash}` : null;
};
export const explorerAddr = (chainId, addr) => {
  const base = CHAINS[chainId]?.blockExplorers?.default?.url;
  return base && addr ? `${base}/address/${addr}` : null;
};
