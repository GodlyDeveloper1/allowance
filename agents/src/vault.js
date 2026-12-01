import { formatUnits, keccak256, stringToHex, decodeEventLog } from "viem";
import { vaultAbi, tokenAbi, write } from "./chain.js";

export const VERDICTS = ["OK", "NEEDS_APPROVAL", "OVER_PER_PAYMENT", "OVER_DAILY", "PAYEE_NOT_ALLOWED", "EXPIRED", "PAUSED", "LOW_BALANCE"];
export const ESCALABLE = new Set([1, 2, 3]);
export const REQUEST_STATUS = ["None", "Pending", "Approved", "Denied", "Used"];

const usd = (raw) => `$${Number(formatUnits(raw, 6)).toFixed(2)}`;

export function reasonText(v, policy, spent, amount) {
  switch (VERDICTS[v]) {
    case "NEEDS_APPROVAL": return `Over your ${usd(policy.approvalThreshold)} ask-me line (spent ${usd(spent)} today)`;
    case "OVER_PER_PAYMENT": return `${usd(amount)} is above your ${usd(policy.perPaymentCap)} per-payment cap`;
    case "OVER_DAILY": return `Would pass today's ${usd(policy.dailyCap)} cap (spent ${usd(spent)})`;
    case "PAYEE_NOT_ALLOWED": return "This agent isn't on your allowed list";
    case "EXPIRED": return "Your rules have expired";
    case "PAUSED": return "You paused spending";
    case "LOW_BALANCE": return "The vault doesn't hold enough";
    default: return "Inside your rules";
  }
}

export const cartHashOf = (flowId) => keccak256(stringToHex(flowId));

export function vault(pub, wallet, address) {
  const read = (functionName, args = []) => pub.readContract({ address, abi: vaultAbi, functionName, args });
  const send = (functionName, args) => write(wallet, pub, { address, abi: vaultAbi, functionName, args });
  const idFrom = (receipt, eventName, key) => {
    for (const log of receipt.logs) {
      try {
        const ev = decodeLog(log);
        if (ev?.eventName === eventName) return ev.args[key];
      } catch {}
    }
    throw new Error(`no ${eventName} event`);
  };
  const decodeLog = (log) => {
    if (log.address.toLowerCase() !== address.toLowerCase()) return null;
    return decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
  };
  return {
    address,
    async policy() {
      const [dailyCap, perPaymentCap, approvalThreshold, expiresAt, anyPayee] = await read("policy");
      return { dailyCap, perPaymentCap, approvalThreshold, expiresAt, anyPayee };
    },
    spentToday: () => read("spentToday"),
    remainingToday: () => read("remainingToday"),
    balance: () => read("balance"),
    token: () => read("token"),
    agent: () => read("agent"),
    paused: () => read("paused"),
    check: async (payee, amount) => Number(await read("check", [payee, amount])),
    request: async (id) => {
      const [payee, amount, expiresAt, reason, status, cartHash] = await read("requests", [id]);
      return { payee, amount, expiresAt, reason: Number(reason), status: Number(status), cartHash };
    },
    async release(payee, amount, cartHash) {
      const { hash, receipt } = await send("release", [payee, amount, cartHash]);
      return { hash, paymentId: idFrom(receipt, "Released", "paymentId") };
    },
    async releaseApproved(requestId) {
      const { hash, receipt } = await send("releaseApproved", [requestId]);
      return { hash, paymentId: idFrom(receipt, "Released", "paymentId") };
    },
    async requestApproval(payee, amount, cartHash) {
      const { hash, receipt } = await send("requestApproval", [payee, amount, cartHash]);
      return { hash, requestId: idFrom(receipt, "ApprovalRequested", "requestId") };
    },
    reportBlocked: (payee, amount, cartHash) => send("reportBlocked", [payee, amount, cartHash]),
    settle: (paymentId, receipt) => send("settle", [paymentId, receipt]),
    async refund(paymentId, amount, token) {
      await write(wallet, pub, { address: token, abi: tokenAbi, functionName: "approve", args: [address, amount] });
      return send("refund", [paymentId]);
    },
  };
}

