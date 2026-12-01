// Deterministic rule compiler: the fallback when the AI compiler isn't reachable,
// and the checker for whatever the AI returns. Plain English in, policy out.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const money = "\\$\\s?(\\d+(?:\\.\\d{1,2})?)";

function find(text, patterns) {
  for (const p of patterns) {
    const m = text.match(new RegExp(p, "i"));
    if (m) return { value: Number(m[1]), said: m[0].trim() };
  }
  return null;
}

function parseDate(text) {
  const t = text.toLowerCase();
  const orig = (mm) => text.substr(mm.index, mm[0].length); // keep the person's own capitals
  let m = t.match(/(?:stop|end|expire|until|till|through)\w*\s+(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(\d{4}))?/);
  if (m) return mk(Number(m[1]), MONTHS.indexOf(m[2]), m[3], orig(m));
  m = t.match(/(?:stop|end|expire|until|till|through)\w*\s+(?:on\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m) return mk(Number(m[2]), MONTHS.indexOf(m[1]), m[3], orig(m));
  m = t.match(/for\s+(\d+)\s+(day|week|month)s?/);
  if (m) {
    const days = Number(m[1]) * (m[2] === "week" ? 7 : m[2] === "month" ? 30 : 1);
    return { ts: Math.floor(Date.now() / 1000) + days * 86400, said: orig(m) };
  }
  return null;
  function mk(day, month, year, said) {
    const now = new Date();
    let y = year ? Number(year) : now.getUTCFullYear();
    let d = Date.UTC(y, month, day, 23, 59, 59);
    if (!year && d < now.getTime()) d = Date.UTC(y + 1, month, day, 23, 59, 59);
    return { ts: Math.floor(d / 1000), said };
  }
}

export function compileRules(text) {
  const daily = find(text, [`(?:up to\\s+)?${money}\\s*(?:a|per|each)\\s*day`, `${money}\\s*daily`, `daily\\s+(?:limit|cap)\\s+(?:of\\s+)?${money}`]);
  const per = find(text, [`(?:max(?:imum)?|at most|no more than|up to)\\s+${money}\\s*(?:per|a|each)\\s*(?:call|payment|request|purchase|transaction)`, `${money}\\s*(?:per|a|each)\\s*(?:call|payment|request|purchase)`]);
  const ask = find(text, [`ask\\s+me\\s+(?:above|over|after|past|beyond)\\s+${money}`, `(?:check with|approve|confirm with)\\s+me\\s+(?:above|over|after)\\s+${money}`]);
  const exp = parseDate(text);
  const t = text.toLowerCase();
  const categories = [];
  if (/data\s*api|data\s*agent|market data|data/.test(t)) categories.push("data-api");
  if (/compute|gpu|inference/.test(t)) categories.push("compute");
  if (/search/.test(t)) categories.push("search");
  const anyPayee = /any\s+(agent|one|body|seller)/.test(t) && !/only/.test(t);
  const verifiedOnly = /only\s+(verified|approved|trusted|known)/.test(t);

  const lines = [];
  const unclear = [];
  if (daily) lines.push({ key: "dailyCap", title: "Daily limit", said: `“${daily.said}”`, value: `$${daily.value}` });
  else unclear.push("How much it may spend per day");
  if (per) lines.push({ key: "perPaymentCap", title: "Per payment", said: `“${per.said}”`, value: `$${per.value}` });
  lines.push({
    key: "payees", title: "Who it can pay",
    said: anyPayee ? "any agent" : verifiedOnly ? `only verified agents${categories.length ? " · " + categories.join(", ") : ""}` : categories.length ? categories.join(", ") : "agents you approve",
    value: anyPayee ? "Anyone" : categories.length ? categories.map((c) => c.replace("-api", " APIs")).join(", ").replace(/^./, (c) => c.toUpperCase()) : "Your list",
  });
  if (ask) lines.push({ key: "approvalThreshold", title: "Ask you first", said: `“${ask.said}”, counted per day`, value: `> $${ask.value}` });
  if (exp) lines.push({ key: "expiresAt", title: "Rules end", said: `“${exp.said}”`, value: new Date(exp.ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) });

  const dailyCap = daily?.value ?? 0;
  const perPaymentCap = per?.value ?? dailyCap;
  if (per && daily && per.value > daily.value) unclear.push("Per-payment cap is bigger than the daily limit");
  if (ask && daily && ask.value >= daily.value) unclear.push("Ask-me line is at or above the daily limit, so it never triggers");

  return {
    source: "parser",
    policy: { dailyCap, perPaymentCap, approvalThreshold: ask?.value ?? 0, expiresAt: exp?.ts ?? 0, anyPayee },
    categories: anyPayee ? [] : categories.length ? categories : [],
    lines,
    unclear,
  };
}

/** Apply a short change request ("raise the daily limit to $25") to the current rules sentence. */
export function applyChange(current, change) {
  const c = change.trim();
  const amt = c.match(/\$\s?(\d+(?:\.\d{1,2})?)/)?.[1];
  let text = current.trim();
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const swap = (re, phrase) => cap(re.test(text) ? text.replace(re, phrase) : `${text.replace(/\.?$/, ",")} ${phrase}.`);
  if (amt && /(day|daily)/i.test(c)) return swap(/(?:up to\s+)?\$\s?\d+(?:\.\d{1,2})?\s*(?:a|per|each)\s*day|\$\s?\d+(?:\.\d{1,2})?\s*daily/i, `up to $${amt} a day`);
  if (amt && /(call|payment|request|each|per)/i.test(c)) return swap(/(?:max(?:imum)?|at most|no more than)\s+\$\s?\d+(?:\.\d{1,2})?\s*(?:per|a|each)\s*(?:call|payment|request|purchase)/i, `max $${amt} per call`);
  if (amt && /(ask|approv|check)/i.test(c)) return swap(/ask\s+me\s+(?:above|over|after|past)\s+\$\s?\d+(?:\.\d{1,2})?/i, `ask me above $${amt}`);
  if (/(never|don'?t|stop)\s+ask/i.test(c)) return text.replace(/,?\s*ask\s+me\s+(?:above|over|after|past)\s+\$\s?\d+(?:\.\d{1,2})?/i, "");
  return `${text.replace(/\.?$/, ".")} ${c.replace(/\.?$/, ".")}`;
}
