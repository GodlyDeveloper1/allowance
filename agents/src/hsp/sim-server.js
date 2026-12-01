// Local stand-in for HSP's Agentic Payment gateway, used until HSP allowlists our IP.
// Same 8 tools, same EIP-3009 TransferWithAuthorization signature, same status names,
// and it really settles on-chain: it submits the signed authorization to the token.
// It is clearly labelled "simulated" everywhere it shows up — never presented as HSP.
import express from "express";
import { randomBytes } from "node:crypto";
import { keccak256, toHex, stringToHex, parseUnits, recoverTypedDataAddress, getAddress, isAddressEqual } from "viem";
import { config } from "../config.js";
import { publicClient, walletFor, tokenAbi, sendTx, receiptOf } from "../chain.js";

const PORT = Number(process.env.HSP_SIM_PORT || 4100);
const QUOTE_TTL_S = 300; // HSP: quotes valid 5 minutes

const pub = publicClient();
const gateway = walletFor(process.env.GATEWAY_KEY || config.agentKey());
const token = getAddress(config.token());
let tokenName;

const orders = new Map(); // flow_id -> order
const payments = new Map(); // payment_request_id -> payment

const id = (p) => `${p}_${randomBytes(6).toString("hex")}`;
const fail = (code, msg) => Object.assign(new Error(msg), { code });

const tools = {
  async get_chain_config() {
    return {
      simulated: true,
      network: config.network === "hskMainnet" ? "hashkey" : config.network === "local" ? "local" : "hashkey-testnet",
      chain_id: config.chain.id,
      tokens: [{ coin: "tUSD", address: token, decimals: 6, payment_protocol: "eip3009" }],
    };
  },

  async create_order({ merchant_name, pay_to, cart_mandate }) {
    if (!merchant_name || !pay_to || !cart_mandate) throw fail("40001", "merchant_name, pay_to and cart_mandate are required");
    const total = cart_mandate?.contents?.payment_request?.details?.total?.amount;
    if (total?.currency !== "USD") throw fail("40002", "cart_mandate amount.currency must be USD");
    const flow_id = id("flow");
    const payment_request_id = id("pr");
    const order = { flow_id, payment_request_id, merchant_name, pay_to: getAddress(pay_to), cart_mandate, usd: total.value, created_at: Date.now() };
    order.cart_hash = keccak256(stringToHex(JSON.stringify(cart_mandate)));
    orders.set(flow_id, order);
    return { flow_id, payment_request_id, payment_url: `http://127.0.0.1:${PORT}/pay/${flow_id}` };
  },

  async get_order({ flow_id }) {
    const o = orders.get(flow_id);
    if (!o) throw fail("40400", "order not found");
    return o;
  },

  async prepare_payment({ flow_id, payer, protocol = "eip3009" }) {
    const o = orders.get(flow_id);
    if (!o) throw fail("40400", "order not found");
    if (protocol !== "eip3009") throw fail("40003", "simulator supports eip3009 only");
    const value = parseUnits(String(o.usd), 6);
    const now = Math.floor(Date.now() / 1000);
    const message = {
      from: getAddress(payer), to: o.pay_to, value: value.toString(),
      validAfter: "0", validBefore: String(now + QUOTE_TTL_S), nonce: toHex(randomBytes(32)),
    };
    const eip712 = {
      domain: { name: tokenName, version: "1", chainId: config.chain.id, verifyingContract: token },
      types: {
        TransferWithAuthorization: [
          { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
        ],
      },
      primaryType: "TransferWithAuthorization",
      message,
    };
    const payment_payload = { flow_id, eip712 };
    return {
      eip712, cart_hash: o.cart_hash, token_total_raw: value.toString(), quote_expires_at: new Date((now + QUOTE_TTL_S) * 1000).toISOString(),
      pay_to: o.pay_to, payer: message.from, payment_request_id: o.payment_request_id,
      payment_payload, payment_mandate_contents: { payment_request_id: o.payment_request_id, merchant_name: o.merchant_name, total: o.usd },
    };
  },

  async finalize_payment({ signature, payment_payload, payment_mandate_contents, cart_hash }) {
    if (!/^0x[0-9a-fA-F]{130}$/.test(signature || "")) throw fail("40004", "signature must be 65 bytes, 0x-prefixed");
    const payment_hash = keccak256(stringToHex(JSON.stringify({ payment_mandate_contents, cart_hash, signature })));
    return { payment_mandate_json: JSON.stringify({ payment_payload, payment_mandate_contents, cart_hash, signature, payment_hash }) };
  },

  async estimate_fee() {
    return { simulated: true, fee_usd: "0.00" };
  },

  async submit_payment({ payment_mandate_json }) {
    const m = JSON.parse(payment_mandate_json);
    const prId = m.payment_mandate_contents.payment_request_id;
    if (payments.has(prId)) return { status: payments.get(prId).status, payment_request_id: prId }; // idempotent
    const { eip712 } = m.payment_payload;
    if (Number(eip712.message.validBefore) <= Math.floor(Date.now() / 1000)) throw fail("30043", "quote expired: prepare_payment again and sign the new eip712");
    const signer = await recoverTypedDataAddress({ ...eip712, signature: m.signature });
    if (!isAddressEqual(signer, eip712.message.from)) throw fail("40005", "signature does not match payer");
    const p = { payment_request_id: prId, flow_id: m.payment_payload.flow_id, status: "payment-submitted", tx_hash: null, status_reason: null };
    payments.set(prId, p);
    settle(p, eip712, m.signature); // async, like the real gateway
    return { status: p.status, payment_request_id: prId };
  },

  async query_payment({ flow_id, payment_request_id, expected_merchant_name }) {
    const prId = payment_request_id || orders.get(flow_id)?.payment_request_id;
    const o = [...orders.values()].find((x) => x.payment_request_id === prId);
    const p = payments.get(prId);
    if (!o) throw fail("40400", "payment not found");
    return {
      simulated: true,
      status: p?.status || "payment-pending",
      attribution_verified: !!expected_merchant_name && expected_merchant_name === o.merchant_name,
      payment: p ? { tx_hash: p.tx_hash, status_reason: p.status_reason, pay_to: o.pay_to, amount_usd: o.usd } : null,
    };
  },
};

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const transient = (e) => !/revert|AuthorizationUsedAlready|InvalidSignature|AuthorizationExpired|insufficient/i.test(String(e?.shortMessage || e?.message));

const receiptFor = (hash, confirmations = 1) => receiptOf(pub, hash, confirmations);

async function settle(p, eip712, signature) {
  const m = eip712.message;
  try {
    p.status = "payment-verified";
    // Send the transfer. If the network blips, check whether it already went through
    // (the authorization nonce is single-use) before trying again.
    let hash = null;
    for (let i = 0; !hash; i++) {
      try {
        hash = await sendTx(gateway, pub, {
          address: token, abi: tokenAbi, functionName: "transferWithAuthorization",
          args: [m.from, m.to, BigInt(m.value), BigInt(m.validAfter), BigInt(m.validBefore), m.nonce, signature],
        });
      } catch (e) {
        const used = await pub.readContract({ address: token, abi: tokenAbi, functionName: "authorizationState", args: [m.from, m.nonce] }).catch(() => false);
        if (used) { p.status = "payment-safe"; p.status_reason = "settled (receipt not retrievable)"; return; }
        if (!transient(e) || i >= 4) throw e;
        await pause(2000 * (i + 1));
      }
    }
    p.tx_hash = hash;
    p.status = "payment-processing";
    const r = await receiptFor(hash);
    if (r.status !== "success") throw new Error("transfer reverted");
    p.status = "payment-included";
    await receiptFor(hash, 2);
    p.status = "payment-safe";
    await receiptFor(hash, 3);
    p.status = "payment-finalized";
  } catch (e) {
    // Only call it failed if the money really didn't move.
    const used = await pub.readContract({ address: token, abi: tokenAbi, functionName: "authorizationState", args: [m.from, m.nonce] }).catch(() => null);
    if (used) { p.status = "payment-safe"; return; }
    p.status = "payment-failed";
    p.status_reason = e.shortMessage || e.message;
  }
}

const app = express();
app.use(express.json());
app.get("/health", (_req, res) => res.json({ status: "ok", simulated: true }));
app.post("/tools/:name", async (req, res) => {
  const fn = tools[req.params.name];
  if (!fn) return res.status(404).json({ error: { code: "40400", message: "unknown tool" } });
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    res.status(400).json({ error: { code: e.code || "50000", message: e.message } });
  }
});

tokenName = await pub.readContract({ address: token, abi: tokenAbi, functionName: "name" });
app.listen(PORT, () => console.log(`[hsp-sim] simulated HSP gateway on :${PORT} (token ${tokenName} ${token})`));
