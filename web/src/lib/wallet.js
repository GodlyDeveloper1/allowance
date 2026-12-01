// Everything that needs a signature goes through the person's browser wallet (MetaMask, OKX, Rabby...).
// No private key ever touches this app.
import { createPublicClient, createWalletClient, custom, http, fallback } from "viem";
import { CHAINS } from "./chains.js";

const listeners = new Set();
// EIP-6963: every installed wallet announces itself, so we can pick MetaMask by name even
// when another extension (Phantom, Coinbase, Brave Wallet...) has taken over window.ethereum.
const found = [];
if (typeof window !== "undefined") {
  addEventListener("eip6963:announceProvider", (e) => {
    if (e.detail?.provider && !found.some((f) => f.info?.uuid === e.detail.info?.uuid)) {
      found.push(e.detail);
      setTimeout(() => listeners.forEach((f) => f()), 0); // tell the UI a new wallet showed up
    }
  });
  dispatchEvent(new Event("eip6963:requestProvider"));
}
const CHOSEN_KEY = "allowance:wallet";
export const onWalletsChanged = (f) => { listeners.add(f); return () => listeners.delete(f); };

/** Every wallet installed in this browser, plus a plain "browser wallet" entry for older wallets. */
export const refreshWallets = () => dispatchEvent(new Event("eip6963:requestProvider"));
export function listWallets() {
  const list = found.map((f) => ({ id: f.info.rdns || f.info.uuid, name: f.info.name, icon: f.info.icon, provider: f.provider }));
  const legacy = typeof window !== "undefined" ? window.ethereum : null;
  if (legacy && !found.some((f) => f.provider === legacy)) {
    list.push({ id: "injected", name: legacy.isMetaMask ? "MetaMask" : legacy.isCoinbaseWallet ? "Coinbase Wallet" : legacy.isBraveWallet ? "Brave Wallet" : "Browser wallet", icon: null, provider: legacy });
  }
  return list;
}
export const chosenWalletId = () => { try { return localStorage.getItem(CHOSEN_KEY); } catch { return null; } };
export function chooseWallet(id) { try { id ? localStorage.setItem(CHOSEN_KEY, id) : localStorage.removeItem(CHOSEN_KEY); } catch {} }

function pick() {
  const list = listWallets();
  const id = chosenWalletId();
  return list.find((w) => w.id === id) || list.find((w) => w.id === "io.metamask") || list[0] || null;
}
export function provider() { return pick()?.provider || null; }
export const walletName = () => pick()?.name || "your wallet";
export const hasWallet = () => listWallets().length > 0;

export function walletError(e) {
  const code = e?.code ?? e?.cause?.code ?? e?.cause?.cause?.code;
  const msg = String(e?.message || e?.details || "");
  if (code === -32002) return `${walletName()} already has a request waiting. Click the ${walletName()} icon in your browser toolbar to answer it.`;
  if (code === 4001 || /user rejected|denied/i.test(msg)) return "You closed the request in your wallet. Press the button again when you're ready.";
  if (code === 4100 || /not been authorized/i.test(msg)) return `${walletName()} hasn't approved this site for that account on this network. Open ${walletName()}, make sure the account you connected is selected, then press the button again. If it still refuses, disconnect this site in ${walletName()} (Connected sites) and connect again.`;
  if (code === 4902) return `${walletName()} doesn't know this network yet. Press the button again and accept "Add network".`;
  if (/insufficient funds/i.test(msg)) return "This wallet has no HSK for gas on this network. Get free testnet HSK at faucet.hsk.xyz, then try again.";
  if (/locked|unlock/i.test(msg)) return `Unlock ${walletName()} first, then try again.`;
  return shortErr(e);
}

export async function connect(id) {
  if (id) chooseWallet(id);
  const p = provider();
  if (!p) throw new Error("No browser wallet found. Install MetaMask from metamask.io, then reload this page.");
  try {
    const [address] = await p.request({ method: "eth_requestAccounts" });
    if (!address) throw new Error(`${walletName()} didn't share an account. Open it and connect an account to this site.`);
    return address;
  } catch (e) {
    throw new Error(walletError(e));
  }
}

/** Forget the connection on our side, and ask the wallet to drop this site's permission if it supports that. */
export async function disconnect() {
  try { await provider()?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }); } catch {}
  chooseWallet(null);
}

export async function currentChainId() {
  if (!hasWallet()) return null;
  return parseInt(await provider().request({ method: "eth_chainId" }), 16);
}

export async function switchChain(chainId) {
  const chain = CHAINS[chainId];
  const hex = "0x" + chainId.toString(16);
  try {
    await provider().request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if (e.code !== 4902 && !/Unrecognized chain|not added/i.test(e.message || "")) throw e;
    await provider().request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: hex, chainName: chain.name, nativeCurrency: chain.nativeCurrency,
        rpcUrls: chain.rpcUrls.default.http,
        blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined,
      }],
    });
  }
}

export function publicClient(chainId) {
  const chain = CHAINS[chainId];
  // Public RPC first; if the browser can't reach it, read through the connected wallet instead.
  const transports = [http(chain.rpcUrls.default.http[0])];
  if (hasWallet()) transports.push(custom(provider()));
  return createPublicClient({ chain, transport: fallback(transports) });
}

export function walletClient(chainId, account) {
  return createWalletClient({ account, chain: CHAINS[chainId], transport: custom(provider()) });
}

/** Ask the wallet to sign and send a contract write, then wait for it to land. */
/**
 * Switch to the right network, then ask the wallet which account it has approved for this site
 * on that network, and sign from exactly that one. (Wallets refuse with "not authorized" when the
 * app signs from an account or network they haven't approved yet, e.g. right after adding a network.)
 */
async function signer(chainId, expected) {
  await ensureChain(chainId);
  let [from] = await provider().request({ method: "eth_accounts" });
  if (!from) [from] = await provider().request({ method: "eth_requestAccounts" });
  if (!from) throw Object.assign(new Error("not been authorized"), { code: 4100 });
  if (expected && from.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`${walletName()} is set to ${from.slice(0, 6)}…${from.slice(-4)}, but this needs ${expected.slice(0, 6)}…${expected.slice(-4)}. Switch accounts in ${walletName()} and try again.`);
  }
  return from;
}

/** Ask the wallet to sign and send a contract write, then wait for it to land. `account` must sign if given. */
export async function send(chainId, account, params) {
  const from = await signer(chainId, account);
  const hash = await walletClient(chainId, from).writeContract({ account: from, chain: CHAINS[chainId], ...params });
  const receipt = await publicClient(chainId).waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction failed on-chain.");
  return { hash, receipt, from };
}

/** Send native coin (HSK) from the connected wallet, e.g. to give the agent gas. */
export async function sendValue(chainId, account, to, valueWei) {
  const from = await signer(chainId, account);
  const hash = await walletClient(chainId, from).sendTransaction({ account: from, chain: CHAINS[chainId], to, value: valueWei });
  const receipt = await publicClient(chainId).waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transfer failed on-chain.");
  return { hash };
}

/** Deploy from whichever account the wallet has approved; returns who deployed it (the owner). */
export async function deploy(chainId, _account, { abi, bytecode, args }) {
  const from = await signer(chainId);
  const hash = await walletClient(chainId, from).deployContract({ account: from, chain: CHAINS[chainId], abi, bytecode, args });
  const receipt = await publicClient(chainId).waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deployment failed.");
  return { hash, address: receipt.contractAddress, block: receipt.blockNumber, from };
}

async function ensureChain(chainId) {
  if ((await currentChainId()) !== chainId) {
    await switchChain(chainId);
    // Some wallets need a moment after switching before they accept requests on the new network.
    for (let i = 0; i < 20 && (await currentChainId()) !== chainId; i++) await new Promise((r) => setTimeout(r, 150));
  }
}

export const shortErr = (e) => (e?.shortMessage || e?.details || e?.message || String(e)).split("\n")[0].slice(0, 180);
