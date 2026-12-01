// The Payment Agent. For every purchase:
//   terms from the receiving agent → HSP prepare_payment (exact quote) → signing firewall
//   → AllowanceVault.check → release | ask the owner | block → sign EIP-712 → HSP finalize/submit
//   → poll until payment-safe/finalized → record the receipt on the vault → collect delivery.
// The agent wallet only ever holds what the vault released for the payment in hand.
import express from "express";
import { EventEmitter } from "node:events";
import { formatUnits, getAddress, isAddressEqual, pad } from "viem";
import { config } from "./config.js";
import { publicClient, walletFor, tokenAbi } from "./chain.js";
import { createHsp, TERMINAL_OK } from "./hsp/index.js";
import { vault as makeVault, VERDICTS, ESCALABLE, REQUEST_STATUS, reasonText, cartHashOf } from "./vault.js";

import { compile } from "./compiler.js";
import { privateKeyToAccount } from "viem/accounts";

// Setup mode: no vault yet. Serve /health and /compile so the web app can help create one.
const setupMode = !process.env.VAULT_ADDRESS;
let pub, agent, hsp, vault, chainCfg, tokenAddr, tokenCfg;
if (!setupMode) {
  pub = publicClient();
  agent = walletFor(config.agentKey());
  hsp = await createHsp();
  vault = makeVault(pub, agent, getAddress(config.vault()));
  for (let i = 0; ; i++) {
    try { chainCfg = await hsp.getChainConfig(); break; }
    catch (e) {
      if (i >= 45) throw new Error(`Couldn't reach HSP (${hsp.mode === "sim" ? "the local simulator on :4100" : config.hspMcpUrl}) after 90s: ${e.message}`);
      if (i === 0) console.log(`[payment-agent] waiting for HSP ${hsp.mode === "sim" ? "simulator" : "gateway"}…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  tokenAddr = getAddress(await vault.token());
  tokenCfg = (chainCfg.tokens || []).find((t) => isAddressEqual(t.address, tokenAddr));
  if (!tokenCfg) throw new Error(`HSP get_chain_config does not list the vault's token ${tokenAddr}. Fund the vault with the token HSP settles in.`);
}

const bus = new EventEmitter();
const log = [];
const emit = (type, data = {}) => {
  const ev = { type, at: new Date().toISOString(), ...data };
  log.push(ev);
  if (log.length > 300) log.shift();
  bus.emit("ev", ev);
  console.log(`[payment-agent] ${type}`, JSON.stringify(data));
  return ev;
};
const usd = (raw) => `$${Number(formatUnits(BigInt(raw), tokenCfg.decimals)).toFixed(2)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Convert uint fields to bigint so the wallet signs exactly HSP's typed data.
function typedForSigning(eip712) {
  const fields = eip712.types[eip712.primaryType];
  const message = { ...eip712.message };
  for (const f of fields) if (f.type.startsWith("uint")) message[f.name] = BigInt(message[f.name]);
  const { EIP712Domain, ...types } = eip712.types;
  return { domain: { ...eip712.domain, chainId: Number(eip712.domain.chainId) }, types, primaryType: eip712.primaryType, message };
}

// Signing firewall: refuse to sign anything that isn't exactly the payment the terms described.
function firewall(prep, terms) {
  const e = prep.eip712, m = e.message;
  const problems = [];
  if (!isAddressEqual(prep.pay_to, terms.pay_to)) problems.push("pay_to differs from the seller's terms");
  if (!isAddressEqual(m.to, terms.pay_to)) problems.push("signature would pay a different address");
  if (!isAddressEqual(m.from, agent.account.address)) problems.push("signature is for a different payer");
  if (String(m.value) !== String(prep.token_total_raw)) problems.push("signed value differs from the quote");
  if (Number(e.domain.chainId) !== config.chain.id) problems.push("wrong chain");
  if (!isAddressEqual(e.domain.verifyingContract, tokenAddr)) problems.push("wrong token contract");
  if (!["TransferWithAuthorization", "PermitTransferFrom"].includes(e.primaryType)) problems.push("unexpected signature type");
  return problems;
}

const prepare = (terms) =>
  hsp.preparePayment({ flow_id: terms.flow_id, payer: agent.account.address, protocol: tokenCfg.payment_protocol || "eip3009" });

async function waitForOwner(requestId, timeoutMs = 55 * 60 * 1000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const r = await vault.request(requestId);
    if (REQUEST_STATUS[r.status] === "Approved") return true;
    if (REQUEST_STATUS[r.status] === "Denied") return false;
    await sleep(2000);
  }
  return false;
}

// Plain-words checks before trying to pay, so problems don't surface as "reverted".
async function preflight() {
  const trusted = await vault.agent();
  if (!isAddressEqual(trusted, agent.account.address)) {
    throw Object.assign(new Error(`The vault doesn't trust this agent yet (it trusts ${trusted.slice(0, 6)}…${trusted.slice(-4)}). Open the dashboard and press "Fix it".`), { fatal: true });
  }
  const gas = await pub.getBalance({ address: agent.account.address });
  if (gas === 0n) throw Object.assign(new Error(`This agent wallet (${agent.account.address}) has no ${config.chain.nativeCurrency.symbol} for network fees. Open the dashboard and press "Fix it" to send it a little.`), { fatal: true });
}

async function buy(query) {
  await preflight();
  const run = Math.random().toString(36).slice(2, 8);
  emit("asking", { run, query });
  const termsRes = await fetch(`${config.dataAgentUrl}/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) });
  if (!termsRes.ok) throw new Error(`seller refused: ${await termsRes.text()}`);
  const { terms } = await termsRes.json();
  emit("terms", { run, seller: terms.seller, amount_usd: terms.amount_usd, pay_to: terms.pay_to, flow_id: terms.flow_id, hsp: hsp.mode });

  let prep = await prepare(terms);
  let problems = firewall(prep, terms);
  if (problems.length) return emit("refused", { run, reason: `Signing firewall: ${problems.join("; ")}` });
  const amount = BigInt(prep.token_total_raw);
  const cartHash = cartHashOf(terms.flow_id);

  const [verdict, policy, spent] = await Promise.all([vault.check(terms.pay_to, amount), vault.policy(), vault.spentToday()]);
  const reason = reasonText(verdict, policy, spent, amount);
  let paymentId, releaseTx;

  if (verdict === 0) {
    ({ paymentId, hash: releaseTx } = await vault.release(terms.pay_to, amount, cartHash));
    emit("released", { run, paymentId: String(paymentId), amount: usd(amount), tx: releaseTx });
  } else if (ESCALABLE.has(verdict)) {
    const { requestId, hash } = await vault.requestApproval(terms.pay_to, amount, cartHash);
    emit("asked", { run, requestId: String(requestId), amount: usd(amount), seller: terms.seller, verdict: VERDICTS[verdict], reason, tx: hash });
    const ok = await waitForOwner(requestId);
    if (!ok) return emit("denied", { run, requestId: String(requestId), amount: usd(amount), reason: "You said no (or the request expired). Nothing moved." });
    ({ paymentId, hash: releaseTx } = await vault.releaseApproved(requestId));
    emit("released", { run, paymentId: String(paymentId), amount: usd(amount), approved: true, tx: releaseTx });
    if (Date.parse(prep.quote_expires_at) - Date.now() < 30_000) {
      prep = await prepare(terms); // quote went stale while waiting for the owner
      problems = firewall(prep, terms);
      if (problems.length || BigInt(prep.token_total_raw) > amount) return failAndRefund(run, paymentId, amount, "Quote changed while you were deciding");
    }
  } else {
    const { hash } = await vault.reportBlocked(terms.pay_to, amount, cartHash);
    return emit("blocked", { run, amount: usd(amount), seller: terms.seller, verdict: VERDICTS[verdict], reason, tx: hash });
  }

  // HSP: check the payer balance before signing.
  const bal = await pub.readContract({ address: tokenAddr, abi: tokenAbi, functionName: "balanceOf", args: [agent.account.address] });
  if (bal < BigInt(prep.token_total_raw)) return failAndRefund(run, paymentId, amount, "Agent wallet balance too low after release");

  let submitted;
  for (let attempt = 0; attempt < 3 && !submitted; attempt++) {
    try {
      const signature = await agent.account.signTypedData(typedForSigning(prep.eip712));
      emit("signed", { run, primaryType: prep.eip712.primaryType, value: usd(prep.token_total_raw) });
      const { payment_mandate_json } = await hsp.finalizePayment({
        signature, payment_payload: prep.payment_payload, payment_mandate_contents: prep.payment_mandate_contents, cart_hash: prep.cart_hash,
      });
      submitted = await hsp.submitPayment({ payment_mandate_json });
      emit("submitted", { run, status: submitted.status });
    } catch (e) {
      if (e.code === "30043") { // quote expired: prepare again, sign the NEW eip712, never reuse a signature
        emit("requote", { run });
        prep = await prepare(terms);
        if (firewall(prep, terms).length || BigInt(prep.token_total_raw) > amount) return failAndRefund(run, paymentId, amount, "New quote didn't match");
        continue;
      }
      // Uncertain submission: don't resubmit, go check the existing payment.
      emit("submit-uncertain", { run, error: e.message });
      break;
    }
  }

  const started = Date.now();
  let q;
  while (true) {
    try {
      q = await hsp.queryPayment({ flow_id: terms.flow_id, payment_request_id: prep.payment_request_id, expected_merchant_name: terms.merchant_name });
      if (TERMINAL_OK.has(q.status) || q.status === "payment-failed") break;
    } catch (e) {
      // A blip while checking isn't a failed payment: keep checking.
      console.log(`[payment-agent] couldn't check payment status (${e.message}); retrying`);
    }
    if (Date.now() - started > 10 * 60 * 1000) return emit("pending-confirmation", { run, flow_id: terms.flow_id, payment_request_id: prep.payment_request_id });
    await sleep(config.pollMs);
  }
  if (q.status === "payment-failed") return failAndRefund(run, paymentId, amount, q.payment?.status_reason || "HSP reported payment-failed");

  const txHash = q.payment?.tx_hash;
  for (let i = 0; ; i++) {
    try { await vault.settle(paymentId, txHash ? pad(txHash, { size: 32 }) : pad("0x0", { size: 32 })); break; }
    catch (e) { if (i >= 4) { console.log(`[payment-agent] couldn't record receipt for payment ${paymentId}: ${e.message}`); break; } await sleep(3000); }
  }
  emit("paid", { run, paymentId: String(paymentId), amount: usd(amount), seller: terms.seller, status: q.status, attribution: q.attribution_verified, receipt: txHash, hsp: hsp.mode });

  const del = await fetch(`${config.dataAgentUrl}/deliver`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ flow_id: terms.flow_id }) });
  const body = await del.json();
  emit(del.ok ? "delivered" : "not-delivered", { run, data: body.data, error: body.error });
  return body;
}

async function failAndRefund(run, paymentId, amount, reason) {
  try { await vault.refund(paymentId, amount, tokenAddr); } catch (e) { reason += ` (refund failed: ${e.shortMessage || e.message})`; }
  return emit("failed", { run, paymentId: String(paymentId), amount: usd(amount), reason });
}

// ─── HTTP API for the web app ────────────────────────────────────────────
const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.setHeader("access-control-allow-origin", process.env.WEB_ORIGIN || "*");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") return res.end();
  next();
});

app.get("/health", async (_req, res) => {
  let address = agent?.account.address;
  if (!address && process.env.AGENT_KEY) try { address = privateKeyToAccount(process.env.AGENT_KEY).address; } catch {}
  let gas = null, vaultAgent = null;
  if (!setupMode) {
    try { gas = Number(await pub.getBalance({ address })) / 1e18; } catch {}
    try { vaultAgent = await vault.agent(); } catch {}
  }
  res.json({ status: "ok", setupMode, agent: address, chainId: config.chain.id, gas, vaultAgent, hsp: hsp?.mode || config.hspMode, compiler: process.env.ANTHROPIC_API_KEY ? "claude" : "parser" });
});

app.post("/compile", async (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "no rules given" });
  res.json(await compile(text));
});

app.use((req, res, next) => (setupMode && ["/state", "/events", "/buy", "/run"].includes(req.path) ? res.status(503).json({ error: "No vault yet: finish setup, add VAULT_ADDRESS to .env and restart." }) : next()));

app.get("/state", async (_req, res) => {
  const [policy, spent, remaining, balance, paused] = await Promise.all([vault.policy(), vault.spentToday(), vault.remainingToday(), vault.balance(), vault.paused()]);
  const s = (x) => x.toString();
  res.json({
    agent: agent.account.address, vault: vault.address, token: { address: tokenAddr, ...tokenCfg }, chainId: config.chain.id, hsp: hsp.mode,
    policy: { dailyCap: s(policy.dailyCap), perPaymentCap: s(policy.perPaymentCap), approvalThreshold: s(policy.approvalThreshold), expiresAt: s(policy.expiresAt), anyPayee: policy.anyPayee },
    spentToday: s(spent), remainingToday: s(remaining), vaultBalance: s(balance), paused, log,
  });
});

app.get("/events", (req, res) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  log.slice(-50).forEach(send);
  bus.on("ev", send);
  req.on("close", () => bus.off("ev", send));
});

let busy = false;
app.post("/buy", async (req, res) => {
  if (busy) return res.status(409).json({ error: "a purchase is already running" });
  busy = true;
  res.status(202).json({ ok: true });
  try { await buy(String(req.body?.query || "BTC market mood")); }
  catch (e) { emit("error", { error: e.shortMessage || e.message }); }
  finally { busy = false; }
});

// Run N purchases back to back (the demo: buy until the cap stops it).
app.post("/run", async (req, res) => {
  if (busy) return res.status(409).json({ error: "already running" });
  const n = Math.min(Number(req.body?.count || 5), 30);
  busy = true;
  res.status(202).json({ ok: true, count: n });
  // Stop for a real "no" (blocked, denied, refused) or a setup problem.
  // A one-off failure is refunded automatically, so keep going, unless it happens twice in a row.
  let failuresInARow = 0;
  try {
    for (let i = 0; i < n; i++) {
      let r;
      try { r = await buy(String(req.body?.query || "BTC market mood") + ` #${i + 1}`); }
      catch (e) {
        emit("error", { error: e.shortMessage || e.message });
        if (e.fatal) break;
        r = { type: "failed" };
      }
      if (r?.type && ["blocked", "denied", "refused"].includes(r.type)) break;
      failuresInARow = r?.type === "failed" ? failuresInARow + 1 : 0;
      if (failuresInARow >= 2) { emit("error", { error: "Stopped after two failed payments in a row. Both were refunded to the vault. Check your internet connection and try again." }); break; }
    }
  } finally { busy = false; }
});

app.listen(config.paymentPort, () =>
  console.log(setupMode
    ? `[payment-agent] setup mode on :${config.paymentPort} (no VAULT_ADDRESS yet) · rule compiler: ${process.env.ANTHROPIC_API_KEY ? "Claude" : "parser"}`
    : `[payment-agent] on :${config.paymentPort} · agent ${agent.account.address} · vault ${vault.address} · HSP ${hsp.mode} · token ${tokenCfg.coin}`)
);

export { buy };
