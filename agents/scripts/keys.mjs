// Makes fresh throwaway keys for the agents' own wallets and saves them in .env.
// These are agent wallets that hold pennies, never your own wallet.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

let env = existsSync(".env") ? readFileSync(".env", "utf8") : existsSync(".env.example") ? readFileSync(".env.example", "utf8") : "";
for (const k of ["AGENT_KEY", "SELLER_KEY"]) {
  const has = env.match(new RegExp(`^${k}=(0x[0-9a-fA-F]{64})`, "m"));
  const pk = has ? has[1] : generatePrivateKey();
  if (!has) env = new RegExp(`^${k}=.*$`, "m").test(env) ? env.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${pk}`) : `${env.trimEnd()}\n${k}=${pk}\n`;
  console.log(`${k === "AGENT_KEY" ? "Research agent (payer)" : "Datahound (seller)    "} wallet: ${privateKeyToAccount(pk).address}${has ? "  (already set)" : ""}`);
}
writeFileSync(".env", env);
console.log("\nSaved in agents/.env (it is git-ignored; never share it).");
console.log("Next: get free testnet HSK for the research agent wallet at https://faucet.hsk.xyz (it pays gas).");
