# Allowance: submission kit

Everything for DoraHacks: the text to paste, the video script, and the shot list.
Deadline: **Wed Dec 2, 20:00 Pacific (Dec 3, 13:00 KST)**.

---

## 1. DoraHacks BUIDL page

**Name:** Allowance

**Tagline (one line):** The spending tool anyone using AI agents needs. Agents can pay each other now; Allowance is what makes it safe to let them.

**Track:** Agent Payments & A2A Settlement (HSP)

**Links:**
- Live site (HSK Chain mainnet by default): https://allowance-pearl.vercel.app
- Live demo vault on HSK testnet: https://allowance-pearl.vercel.app/app?chain=133&vault=0x5800d06414e8aea399e1acc855e4c4835f746ba8
- Code: `https://github.com/GodlyDeveloper1/allowance`
- Demo video: https://youtu.be/MSt4ZWG3e-E
- Vault on HSK testnet: `0x5800d06414e8aea399e1acc855e4c4835f746ba8` (https://testnet-explorer.hsk.xyz/address/0x5800d06414e8aea399e1acc855e4c4835f746ba8)

### Description (paste as-is)

**The problem.** AI agents can now pay other agents. A research agent buys data per call, a coding agent rents compute, a shopping agent checks out. But nobody hands an agent a blank cheque. Before a company lets an agent spend, it needs hard limits: how much per day, per payment, to whom, and when a human must say yes. Today those limits live in the agent's own code, so a buggy or hijacked agent simply ignores them.

**What Allowance does.** The owner writes the rules in plain English:

> "Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10. Stop on 31 December."

Allowance turns that into a policy and locks it into a vault contract on HSK Chain. The money sits in the vault, not in the agent. For every purchase:

1. The receiving agent (our demo seller, *Datahound*) sends payment terms and opens an HSP order (Cart Mandate).
2. The Payment Agent asks HSP for the exact quote, then asks the vault: *is this payment inside the rules?*
3. **Inside the rules:** the vault releases exactly that amount to the agent's wallet, the agent signs HSP's EIP-712 authorisation (EIP-3009 `TransferWithAuthorization`), and the payment settles on-chain through the HSP gateway. The receipt is written back to the vault.
4. **Above the owner's ask-me line:** the owner gets a one-tap Approve / Deny (signed in their wallet).
5. **Outside the rules:** blocked, with the reason recorded on-chain.

**Why it's different.** The limits are enforced by the contract, not by the agent's own code. The agent's wallet never holds more than the single payment in hand, so even a compromised agent can't spend past the owner's limit. Every payment, block and approval is an on-chain event, so the dashboard is a live, auditable record.

**What's built (all working on HSK testnet):**
- `AllowanceVault.sol`: daily cap, per-payment cap, ask-me line (counted on today's total), allowed agents and categories, expiry, pause, single-use approvals that expire after an hour, refunds, and on-chain receipts. 17 tests.
- **Payment Agent:** HSP flow `create_order → prepare_payment → sign EIP-712 → finalize_payment → submit_payment → query_payment`, a *signing firewall* (refuses to sign anything that doesn't pay exactly the quoted seller, amount, chain and token), re-quote on expiry (HSP error 30043), automatic refund on failure, and safe retries on network blips (it signs once and re-sends the same bytes, so a retry can never pay twice).
- **Datahound:** a second, real agent that sells data per call and only delivers once HSP reports the payment safe and attributed.
- **Web app:** write rules in plain English and see the compiled policy, create the vault through your own wallet (no private keys anywhere), a live budget dial, balances, a payments feed with explorer receipts, one-tap approvals, and pause.
- **Rule compiler:** Claude reads the rules when an API key is set; a built-in parser checks every result.

**HSP status (honest note).** The live HSP client is implemented against HSP's Agentic Payment guide (MCP over Streamable HTTP, all 8 tools, EIP-3009 signing). HSP's QA gateway requires the caller's IP to be allowlisted by HSP Operations, which we requested and are awaiting. Until then the demo runs against a local stand-in with the same tools, the same EIP-712 signature and the same status names, which really settles on HSK testnet with a test stablecoin; it is labelled "simulated" everywhere. Switching is one setting (`HSP_MODE=live`).

**Tech:** Solidity 0.8.24 + OpenZeppelin, Hardhat, Node.js, viem, Express, React + Vite, HSK Chain (testnet 133 / mainnet 177), HSP Agentic Payment (AP2-style Cart & Payment Mandates).

**What's next:** go live on HSP, multi-agent vaults (one vault, many agents, each with its own limits), monthly caps and weekday rules, and a mobile approval app.

---

## 2. Demo video (2:30 max)

Look: same as the site: yellow `#FFD84D`, black, white, Montserrat. Fast cuts, big text, moving numbers. Voice: warm and human, not robotic. Record your own voice (best) or use ElevenLabs with a natural voice.

| Time | On screen | Voice-over |
| --- | --- | --- |
| 0:00–0:08 | Black screen, big yellow text slams in: **"Agents can pay each other now."** then **"Would you give one your card?"** | "AI agents can pay each other now. Would you hand one your card?" |
| 0:08–0:18 | Landing page hero: padlock floats, chips drift as you scroll. | "This is Allowance: the spending tool anyone using AI agents needs. You set the rules, and the chain enforces them." |
| 0:18–0:35 | Rules page: type the sentence; the black card fills in line by line. | "I write my rules the way I'd say them. Twenty dollars a day on data, two dollars per call, only verified agents, and ask me above ten." |
| 0:35–0:50 | Setup: Create my vault, MetaMask confirms; the steps tick yellow. | "One signature locks them into a vault on HSK Chain. My agent never holds my money; the vault does." |
| 0:50–1:20 | Dashboard: press Run research agent. Payments drop into the feed, the dial sweeps, numbers count up. Cut to Activity page steps. | "Now my research agent buys market data from another agent, Datahound, one call at a time. Each payment goes through HSP: the vault checks the rules, releases exactly one payment, the agent signs, and it settles on-chain." |
| 1:20–1:45 | Dial hits $9. Black "Needs your OK" card appears. Press Approve, MetaMask, Approved pill. | "At ten dollars it stops and asks me. One tap, and it carries on." |
| 1:45–2:00 | Show a blocked payment (pause spending, run once; or show the Blocked tile). | "Anything outside my rules is blocked, with the reason, on-chain." |
| 2:00–2:15 | Click a receipt; explorer opens on the transaction. | "Every payment has a receipt you can check." |
| 2:15–2:30 | Back to yellow. Big text: **"Set the limit. Let it pay."** Logo, HSK Chain · HSP. | "Allowance. Set the limit, and let it pay." |

**Shot list to record (screen, 1440 px wide, browser zoomed to 100%):**
1. Landing page: slow scroll from top to the phones section.
2. Rules page: type the sentence fresh (clear the box first).
3. Dashboard: press Run research agent, record until the approval card, approve.
4. Activity page while a payment runs.
5. Click a receipt so the explorer opens.

Tip: record each shot separately; it's easier to cut. Use QuickTime (File → New Screen Recording) or the Mac's Cmd+Shift+5.

---

## 3. Before submitting: checklist
- [ ] Full run on testnet: 6 payments, one approval, one denial
- [ ] Code pushed to GitHub (public)
- [ ] Site live on Vercel
- [ ] Video uploaded (YouTube, unlisted is fine)
- [ ] BUIDL page filled in and submitted on DoraHacks
- [ ] (To claim a prize) deploy to HSK mainnet with a tiny deposit
