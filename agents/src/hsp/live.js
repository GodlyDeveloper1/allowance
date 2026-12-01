// HSP Agentic Payment over MCP (Streamable HTTP), per HSP's guide rev 2026-10-30.
// Requires HSP Operations to allowlist this machine's public IPv4 first.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const REQUIRED_TOOLS = [
  "get_chain_config", "create_order", "get_order", "prepare_payment",
  "finalize_payment", "estimate_fee", "submit_payment", "query_payment",
];

export async function createLiveHsp(url) {
  const client = new Client({ name: "allowance-payment-agent", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  const { tools } = await client.listTools();
  const names = new Set(tools.map((t) => t.name));
  const missing = REQUIRED_TOOLS.filter((t) => !names.has(t));
  // The guide: all eight tools must be present before signing; stop if finalize_payment is missing.
  if (missing.length) throw new Error(`HSP MCP is missing tools: ${missing.join(", ")} — stopping before any signature`);

  async function call(name, args) {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (res.isError) {
      const err = new Error(`HSP ${name} failed: ${text}`);
      err.code = String(data?.code ?? (text.match(/\b(\d{5})\b/) || [])[1] ?? "");
      throw err;
    }
    return data;
  }

  return {
    mode: "live",
    schemas: Object.fromEntries(tools.map((t) => [t.name, t.inputSchema])),
    getChainConfig: () => call("get_chain_config", {}),
    createOrder: (a) => call("create_order", a),
    getOrder: (a) => call("get_order", a),
    preparePayment: (a) => call("prepare_payment", a),
    finalizePayment: (a) => call("finalize_payment", a),
    estimateFee: (a) => call("estimate_fee", a),
    submitPayment: (a) => call("submit_payment", a),
    queryPayment: (a) => call("query_payment", a),
    close: () => client.close(),
  };
}
