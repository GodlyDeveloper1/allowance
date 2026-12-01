import { config } from "../config.js";
import { createLiveHsp } from "./live.js";

/** HTTP client for the local HSP simulator — same method names as the live MCP client. */
function createSimHsp(base) {
  const call = async (name, args = {}) => {
    const res = await fetch(`${base}/tools/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) });
    const body = await res.json();
    if (!res.ok) throw Object.assign(new Error(`HSP(sim) ${name} failed: ${body.error?.message}`), { code: body.error?.code });
    return body;
  };
  return {
    mode: "sim",
    getChainConfig: () => call("get_chain_config"),
    createOrder: (a) => call("create_order", a),
    getOrder: (a) => call("get_order", a),
    preparePayment: (a) => call("prepare_payment", a),
    finalizePayment: (a) => call("finalize_payment", a),
    estimateFee: (a) => call("estimate_fee", a),
    submitPayment: (a) => call("submit_payment", a),
    queryPayment: (a) => call("query_payment", a),
    close: async () => {},
  };
}

export async function createHsp() {
  if (config.hspMode === "live") return createLiveHsp(config.hspMcpUrl);
  return createSimHsp(process.env.HSP_SIM_URL || `http://127.0.0.1:${process.env.HSP_SIM_PORT || 4100}`);
}

/** An AP2-style Cart Mandate. HSP requires amount.currency = "USD". */
export function cartMandate({ id, label, usd, merchantName }) {
  const amount = { currency: "USD", value: String(usd) };
  return {
    contents: {
      id,
      merchant_name: merchantName,
      user_cart_confirmation_required: false,
      payment_request: {
        method_data: [{ supported_methods: "hsp" }],
        details: { id, display_items: [{ label, amount }], total: { label: "Total", amount } },
      },
    },
  };
}

export const TERMINAL_OK = new Set(["payment-safe", "payment-finalized"]);
export const PENDING = new Set(["payment-pending", "payment-submitted", "payment-verified", "payment-processing", "payment-included", "payment-timeout"]);
