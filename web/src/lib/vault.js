import { decodeEventLog, keccak256, stringToHex } from "viem";
import vaultArt from "../abi/AllowanceVault.json";
import tokenArt from "../abi/TestUSD3009.json";
import { publicClient } from "./wallet.js";

export const vaultAbi = vaultArt.abi;
export const vaultBytecode = vaultArt.bytecode;
export const tokenAbi = tokenArt.abi;
export const tokenBytecode = tokenArt.bytecode;
export const VERDICTS = ["OK", "NEEDS_APPROVAL", "OVER_PER_PAYMENT", "OVER_DAILY", "PAYEE_NOT_ALLOWED", "EXPIRED", "PAUSED", "LOW_BALANCE"];
export const REASON_TEXT = {
  NEEDS_APPROVAL: "Over your ask-me line for today",
  OVER_PER_PAYMENT: "Above your per-payment cap",
  OVER_DAILY: "Would pass today's limit",
  PAYEE_NOT_ALLOWED: "Not on your allowed list",
  EXPIRED: "Your rules have expired",
  PAUSED: "You paused spending",
  LOW_BALANCE: "The vault doesn't hold enough",
};
export const category = (name) => keccak256(stringToHex(name));

// ── Reading the vault's history ──────────────────────────────────────────
// Public RPCs cap how many blocks one log request may cover (HSK testnet ≈ 10,000), so the
// history is read in windows, and remembered: each refresh only asks for the new blocks.
const logCache = new Map(); // `${chainId}:${vault}` → { next: bigint, logs: [] }
const blockTimes = new Map();
const WINDOW = 5000n;

/**
 * First block where the vault had code (binary search), for links that didn't carry the deploy block.
 * Some public RPCs can't answer questions about old blocks; then fall back to the last ~2 days of blocks.
 */
async function findDeployBlock(pub, vault, latest) {
  const fallback = latest > 200000n ? latest - 200000n : 0n;
  try {
    let lo = 0n, hi = latest;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      const code = await pub.getCode({ address: vault, blockNumber: mid });
      if (code && code !== "0x") hi = mid; else lo = mid + 1n;
    }
    // Sanity check: the answer must have code, or the RPC wasn't answering for old blocks.
    const at = await pub.getCode({ address: vault, blockNumber: lo });
    return at && at !== "0x" ? lo : fallback;
  } catch { return fallback; }
}

const inflight = new Map();
// One read at a time per vault: two overlapping polls used to append the same window twice.
export function vaultLogs(pub, chainId, vault, fromBlock = 0n, windowSize = WINDOW) {
  const key = `${chainId}:${vault.toLowerCase()}`;
  const prev = inflight.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(() => readLogs(pub, key, vault, fromBlock, windowSize));
  inflight.set(key, run);
  return run;
}

async function readLogs(pub, key, vault, fromBlock, windowSize) {
  const latest = await pub.getBlockNumber();
  let c = logCache.get(key);
  if (!c) {
    let start = BigInt(fromBlock || 0);
    if (start === 0n && latest > windowSize) start = await findDeployBlock(pub, vault, latest);
    c = { next: start, logs: [], seen: new Set() };
    logCache.set(key, c);
  }
  let size = windowSize;
  while (c.next <= latest) {
    const to = c.next + size - 1n > latest ? latest : c.next + size - 1n;
    try {
      const part = await pub.getLogs({ address: vault, fromBlock: c.next, toBlock: to });
      for (const l of part) {
        const id = `${l.transactionHash}:${l.logIndex}`;
        if (!c.seen.has(id)) { c.seen.add(id); c.logs.push(l); }
      }
      c.next = to + 1n;
    } catch (e) {
      // Still too big for this RPC: halve the window and try again.
      if (size > 100n && /limit|range|too (many|large)|exceed/i.test(String(e?.details || e?.message))) { size /= 2n; continue; }
      throw e;
    }
  }
  return c.logs;
}

/** Everything the dashboard needs, read straight from the chain. */
export async function readVault(chainId, vault, fromBlock = 0n) {
  const pub = publicClient(chainId);
  const r = (functionName, args = []) => pub.readContract({ address: vault, abi: vaultAbi, functionName, args });
  const [policy, spentToday, remainingToday, balance, paused, owner, agent, token, requestCount, policyURI] = await Promise.all([
    r("policy"), r("spentToday"), r("remainingToday"), r("balance"), r("paused"), r("owner"), r("agent"), r("token"), r("requestCount"), r("policyURI"),
  ]);
  const [dailyCap, perPaymentCap, approvalThreshold, expiresAt, anyPayee] = policy;

  const logs = await vaultLogs(pub, chainId, vault, fromBlock);
  const events = [];
  for (const log of logs) {
    try {
      const ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
      events.push({ ...ev, blockNumber: log.blockNumber, tx: log.transactionHash, logIndex: log.logIndex });
    } catch {}
  }
  // Block times for the feed (cached per block).
  const blocks = [...new Set(events.map((e) => e.blockNumber))].slice(-60);
  const times = {};
  await Promise.all(blocks.map(async (b) => {
    const k = `${chainId}:${b}`;
    if (!blockTimes.has(k)) blockTimes.set(k, (await pub.getBlock({ blockNumber: b })).timestamp);
    times[b] = blockTimes.get(k);
  }));

  const settled = {}, refunded = {}, decided = {}, payees = {}, categories = {};
  for (const e of events) {
    if (e.eventName === "PayeeSet") payees[e.args.payee.toLowerCase()] = { address: e.args.payee, allowed: e.args.allowed, category: e.args.category };
    if (e.eventName === "CategorySet") categories[e.args.category] = e.args.allowed;
    if (e.eventName === "Settled") settled[e.args.paymentId] = e.args.receipt;
    if (e.eventName === "Refunded") refunded[e.args.paymentId] = true;
    if (e.eventName === "ApprovalDecided") decided[e.args.requestId] = e.args.approved;
  }

  const feed = [];
  for (const e of events) {
    const at = times[e.blockNumber];
    if (e.eventName === "Released") {
      const id = e.args.paymentId;
      feed.push({
        key: e.tx + e.logIndex, kind: refunded[id] ? "refunded" : e.args.requestId > 0n ? "approved" : "paid",
        settled: !!settled[id], payee: e.args.payee, amount: e.args.amount, tx: e.tx, receipt: settled[id], at, block: e.blockNumber,
      });
    }
    if (e.eventName === "Blocked") feed.push({ key: e.tx + e.logIndex, kind: "blocked", payee: e.args.payee, amount: e.args.amount, reason: VERDICTS[e.args.reason], tx: e.tx, at, block: e.blockNumber });
    if (e.eventName === "ApprovalRequested") {
      const d = decided[e.args.requestId];
      if (d === false) feed.push({ key: e.tx + e.logIndex, kind: "denied", payee: e.args.payee, amount: e.args.amount, reason: VERDICTS[e.args.reason], tx: e.tx, at, block: e.blockNumber });
    }
  }
  feed.sort((a, b) => Number(b.block - a.block));

  // Open approval requests (newest first).
  const pending = [];
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (let id = requestCount; id > 0n && pending.length < 5 && requestCount - id < 20n; id--) {
    const [payee, amount, reqExpires, reason, status] = await r("requests", [id]);
    if (Number(status) === 1 && reqExpires > now) pending.push({ id, payee, amount, reason: VERDICTS[reason], expiresAt: reqExpires });
  }

  // Last 7 UTC days of spend.
  const today = Math.floor(Date.now() / 86400000);
  const week = await Promise.all([...Array(7)].map((_, i) => r("spentOn", [BigInt(today - 6 + i)])));

  return {
    policy: { dailyCap, perPaymentCap, approvalThreshold, expiresAt, anyPayee },
    spentToday, remainingToday, balance, paused, owner, agent, token, feed, pending, week, policyURI,
    rulesText: decodeRules(policyURI),
    payees: Object.values(payees).filter((p) => p.allowed || (p.category !== ZERO && categories[p.category])),
    blockedToday: feed.filter((f) => f.kind === "blocked" && Number(f.at) >= today * 86400).length,
  };
}

export async function tokenInfo(chainId, token) {
  const pub = publicClient(chainId);
  const [symbol, decimals] = await Promise.all([
    pub.readContract({ address: token, abi: tokenAbi, functionName: "symbol" }),
    pub.readContract({ address: token, abi: tokenAbi, functionName: "decimals" }),
  ]);
  return { symbol, decimals: Number(decimals) };
}

const ZERO = "0x" + "0".repeat(64);
function decodeRules(uri) {
  if (!uri) return "";
  if (uri.startsWith("data:text/plain,")) { try { return decodeURIComponent(uri.slice(16)); } catch { return uri.slice(16); } }
  return "";
}
