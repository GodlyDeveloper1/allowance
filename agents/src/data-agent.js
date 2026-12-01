// "Datahound" — the receiving agent. It sells one data answer per paid call.
// It publishes payment terms, opens the HSP order (Cart Mandate), and only delivers
// once HSP reports the payment safe/finalized AND attributed to this order.
import express from "express";
import { randomBytes } from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "./config.js";
import { createHsp, cartMandate, TERMINAL_OK } from "./hsp/index.js";

const seller = privateKeyToAccount(config.sellerKey());
const hsp = await createHsp();
const PRICE_USD = process.env.DATA_PRICE_USD || "1.50";
const sold = new Map(); // flow_id -> { query, delivered }

// Demo dataset: clearly synthetic, generated per query so every call returns something.
function answer(query) {
  const seed = [...query].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const r = (n) => ((seed >>> n) % 1000) / 10;
  return {
    query,
    note: "Synthetic demo data from the Datahound demo agent",
    signals: { sentiment: r(1).toFixed(1), volumeIndex: r(5).toFixed(1), momentum: (r(9) - 50).toFixed(1) },
    generatedAt: new Date().toISOString(),
  };
}

const app = express();
app.use(express.json());
app.use((req, res, next) => { res.setHeader("access-control-allow-origin", process.env.WEB_ORIGIN || "*"); res.setHeader("access-control-allow-headers", "content-type"); if (req.method === "OPTIONS") return res.end(); next(); });

app.get("/.well-known/agent-card.json", (_req, res) =>
  res.json({
    name: "Datahound",
    description: "Sells one market-data answer per call. Pays out through HSP on HSK Chain.",
    url: config.dataAgentUrl,
    skills: [{ id: "market-data", name: "Market data per call", price: { currency: "USD", value: PRICE_USD } }],
    payTo: seller.address,
    category: "data-api",
    chainId: config.chain.id,
    capabilities: { extensions: [{ uri: "https://github.com/google-agentic-commerce/ap2", required: true }] },
  })
);

// Step 1 of A2A: the payment agent asks for terms; we open an HSP order for exactly this call.
app.post("/quote", async (req, res) => {
  try {
    const query = String(req.body?.query || "BTC market mood").slice(0, 200);
    const orderId = `dh_${randomBytes(5).toString("hex")}`;
    const cart = cartMandate({ id: orderId, label: `Market data: ${query}`, usd: PRICE_USD, merchantName: config.merchantName });
    const order = await hsp.createOrder({ merchant_name: config.merchantName, pay_to: seller.address, cart_mandate: cart });
    sold.set(order.flow_id, { query, delivered: false });
    res.json({
      terms: {
        seller: "Datahound", category: "data-api", pay_to: seller.address, amount_usd: PRICE_USD,
        merchant_name: config.merchantName, flow_id: order.flow_id, payment_request_id: order.payment_request_id,
        payment_url: order.payment_url, memo: `Market data: ${query}`, hsp_mode: hsp.mode,
      },
    });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// Step 2: after paying, the payment agent asks for delivery. We check HSP ourselves.
app.post("/deliver", async (req, res) => {
  const flow_id = req.body?.flow_id;
  const sale = sold.get(flow_id);
  if (!sale) return res.status(404).json({ error: "unknown order" });
  if (sale.delivered) return res.status(409).json({ error: "already delivered" });
  try {
    const q = await hsp.queryPayment({ flow_id, expected_merchant_name: config.merchantName });
    if (!TERMINAL_OK.has(q.status) || !q.attribution_verified) return res.status(402).json({ error: "not paid yet", status: q.status });
    sale.delivered = true;
    res.json({ data: answer(sale.query), receipt: q.payment?.tx_hash, status: q.status });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.listen(config.dataPort, () => console.log(`[data-agent] Datahound on :${config.dataPort} · pays to ${seller.address} · HSP ${hsp.mode}`));
