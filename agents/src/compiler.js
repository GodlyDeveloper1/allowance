// Turns plain-English spending rules into an AllowanceVault policy.
// Uses Claude when ANTHROPIC_API_KEY is set; otherwise (or if the reply doesn't validate) the rule parser.
import { compileRules } from "./rules-parser.js";

const SYSTEM = `You turn a person's plain-English spending rules for their AI agent into a JSON policy.
Return ONLY JSON, no prose, with this exact shape:
{"policy":{"dailyCap":number,"perPaymentCap":number,"approvalThreshold":number,"expiresAt":"YYYY-MM-DD"|null,"anyPayee":boolean},
 "categories":[string],
 "lines":[{"key":"dailyCap"|"perPaymentCap"|"payees"|"approvalThreshold"|"expiresAt","title":string,"said":string,"value":string}],
 "unclear":[string]}
Rules:
- Amounts are US dollars as plain numbers (20 not "$20").
- dailyCap: the most it may spend per UTC day. perPaymentCap: the most per single payment/call; if not stated, use dailyCap.
- approvalThreshold: once TODAY'S TOTAL spend would pass this, every further payment needs the owner's OK ("ask me above $10" → 10). 0 if never.
- expiresAt: date the rules stop, or null. Today is ${new Date().toISOString().slice(0, 10)}.
- anyPayee true only if they explicitly allow any agent/anyone. categories: kebab-case kinds of seller allowed, e.g. "data-api", "compute", "search".
- lines: one per rule, title short ("Daily limit"), said = the person's own words in curly quotes, value short ("$20", "> $10", "31 Dec 2026", "Data APIs").
- unclear: anything missing (e.g. no daily limit) or contradictory (per-payment above daily, ask-me line at/above daily). Empty if fine.`;

function validate(j) {
  const p = j?.policy;
  const num = (x) => typeof x === "number" && isFinite(x) && x >= 0;
  if (!p || !num(p.dailyCap) || !num(p.perPaymentCap ?? p.dailyCap) || !num(p.approvalThreshold ?? 0)) return null;
  let expiresAt = 0;
  if (p.expiresAt) {
    const t = Date.parse(p.expiresAt + "T23:59:59Z");
    if (!isFinite(t)) return null;
    expiresAt = Math.floor(t / 1000);
  }
  return {
    source: "ai",
    policy: { dailyCap: p.dailyCap, perPaymentCap: p.perPaymentCap ?? p.dailyCap, approvalThreshold: p.approvalThreshold ?? 0, expiresAt, anyPayee: !!p.anyPayee },
    categories: Array.isArray(j.categories) ? j.categories.filter((c) => /^[a-z0-9-]{2,32}$/.test(c)) : [],
    lines: Array.isArray(j.lines) ? j.lines.slice(0, 8).map((l) => ({ key: String(l.key), title: String(l.title), said: String(l.said), value: String(l.value) })) : [],
    unclear: Array.isArray(j.unclear) ? j.unclear.map(String).slice(0, 5) : [],
  };
}

export async function compile(text) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return compileRules(text);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", max_tokens: 800, system: SYSTEM, messages: [{ role: "user", content: text.slice(0, 1000) }] }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Claude ${res.status}`);
    const body = await res.json();
    const raw = body.content?.find((c) => c.type === "text")?.text || "";
    const out = validate(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
    if (!out) throw new Error("reply didn't validate");
    // Safety net: if the parser found a limit the model missed, flag it rather than silently dropping it.
    const check = compileRules(text);
    if (check.policy.dailyCap && check.policy.dailyCap !== out.policy.dailyCap) out.unclear.push(`Double-check the daily limit: read as $${out.policy.dailyCap}`);
    return out;
  } catch (e) {
    console.warn("[compiler] falling back to parser:", e.message);
    return compileRules(text);
  }
}
