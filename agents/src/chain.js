import { createPublicClient, createWalletClient, http, encodeFunctionData, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "./config.js";
import vaultArtifact from "./abi/AllowanceVault.json" with { type: "json" };
import tokenArtifact from "./abi/TestUSD3009.json" with { type: "json" };

export const vaultAbi = vaultArtifact.abi;
export const tokenAbi = tokenArtifact.abi;
export const artifacts = { vault: vaultArtifact, token: tokenArtifact };

// Public testnet RPCs blip now and then: retry a few times with a pause before giving up.
const RETRY = { retryCount: 6, retryDelay: 1000, timeout: 30_000 };

export function publicClient() {
  return createPublicClient({ chain: config.chain, transport: http(config.rpcUrl, RETRY) });
}

export function walletFor(privateKey) {
  const account = privateKeyToAccount(privateKey);
  return { account, client: createWalletClient({ account, chain: config.chain, transport: http(config.rpcUrl, RETRY) }) };
}

const transientErr = (e) => /HTTP request failed|fetch failed|timed? ?out|ECONNRESET|ECONNREFUSED|socket|network|502|503|504/i.test(String(e?.shortMessage || e?.message || e?.details));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Send a contract call safely on a flaky network: sign it ONCE, then re-send that same signed
 * transaction until a node accepts it. Re-sending identical bytes can never pay twice.
 * Returns the transaction hash.
 */
export async function sendTx(wallet, pub, { address, abi, functionName, args }) {
  const data = encodeFunctionData({ abi, functionName, args });
  let request;
  for (let i = 0; ; i++) {
    try { request = await wallet.client.prepareTransactionRequest({ account: wallet.account, chain: config.chain, to: address, data }); break; }
    catch (e) { if (!transientErr(e) || i >= 5) throw e; await sleep(1500); }
  }
  const serializedTransaction = await wallet.account.signTransaction(request);
  const hash = keccak256(serializedTransaction);
  for (let i = 0; ; i++) {
    try { await pub.sendRawTransaction({ serializedTransaction }); return hash; }
    catch (e) {
      if (/already known|known transaction|nonce too low|already imported/i.test(String(e?.details || e?.message))) return hash; // our earlier send got through
      if (!transientErr(e) || i >= 8) throw e;
      await sleep(1500);
    }
  }
}

/** Wait for a receipt, riding out network blips. */
export async function receiptOf(pub, hash, confirmations = 1) {
  for (let i = 0; ; i++) {
    try { return await pub.waitForTransactionReceipt({ hash, confirmations, timeout: 90_000 }); }
    catch (e) { if (i >= 8) throw e; await sleep(3000); }
  }
}

/** Send a contract write and wait for it to be mined. */
export async function write(wallet, pub, params) {
  const hash = await sendTx(wallet, pub, params);
  const receipt = await receiptOf(pub, hash);
  if (receipt.status !== "success") throw new Error(`tx reverted: ${hash}`);
  return { hash, receipt };
}
