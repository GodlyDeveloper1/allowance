// LOCAL TEST ONLY: read a vault the way the dashboard does.
import { readVault } from "../src/lib/vault.js";
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const d = await readVault(31337, process.argv[2], 0n);
const usd = (x) => "$" + (Number(x) / 1e6).toFixed(2);
console.log({ spentToday: usd(d.spentToday), left: usd(d.remainingToday), balance: usd(d.balance), owner: d.owner, rules: d.rulesText, payees: d.payees.length, pending: d.pending.map((p) => [String(p.id), usd(p.amount), p.reason]), blockedToday: d.blockedToday, week: d.week.map(usd) });
console.log(d.feed.slice(0, 10).map((f) => `${f.kind.padEnd(9)} ${usd(f.amount)} settled=${!!f.settled} ${f.reason || ""}`).join("\n"));
