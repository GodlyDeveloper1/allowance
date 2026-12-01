# Allowance — the spending tool anyone using AI agents needs

**Live:** https://allowance-pearl.vercel.app · **Demo video:** https://youtu.be/MSt4ZWG3e-E · **Vault on HSK testnet:** [0x5800…6ba8](https://testnet-explorer.hsk.xyz/address/0x5800d06414e8aea399e1acc855e4c4835f746ba8)

**Agents can pay each other now. Allowance is the spending tool that makes it safe to let them.**

Built for the HSK Chain Horizon Hackathon (Seoul) · Agent Payments & A2A Settlement track · HSP (HashKey Settlement Platform).

The owner writes rules in plain English — *"Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10"*. Claude turns them into a policy that lives in a vault contract on HSK Chain. When another agent sends payment terms, the Payment Agent checks the vault first:

- **Inside the rules** → the vault releases exactly that payment to the agent's wallet, the agent signs HSP's EIP-712 authorisation, and HSP's Gateway settles it on-chain. The receipt is recorded on the vault.
- **Above your ask-me line** → you get a one-tap approve or deny.
- **Outside the rules** → blocked, with the reason, on-chain.

The agent's wallet never holds more than the payment in hand, so even a compromised agent can't spend past your limit.

## What's here

| Folder | What it is |
| --- | --- |
| `contracts/` | `AllowanceVault.sol` (policy, caps, ask-me line, allowed agents/categories, approvals, expiry, receipts) + `TestUSD3009.sol` (testnet-only tUSD with EIP-3009). 17 tests. |
| `agents/` | Payment Agent (buyer), Datahound data agent (seller), HSP client (live MCP) + a local HSP simulator, AI rule compiler. |
| `web/` | The app: landing page, dashboard, rules, setup (deploys through your browser wallet), agent activity. |

## Try it locally in one command (no wallet, no gas)

```bash
cd contracts && npm install && cd ../agents && npm install
npm run local            # private chain + vault + HSP simulator + both agents
# another Terminal:
cd web && npm install && npm run dev   # then open the link `npm run local` prints
npm run local:approve                  # approve whatever the agent is asking for (or local:deny)
```

## Run it on HSK testnet (Mac, Node 18+, no private keys in Terminal)

```bash
# 1. Contracts: run the tests
cd ~/Documents/Godlyfiles/allowance/contracts
npm install && npx hardhat test

# 2. Agents: make throwaway wallets for the two demo agents
cd ../agents
npm install
cp .env.example .env
npm run keys          # prints the research agent's and Datahound's wallet addresses
npm start             # starts in setup mode until the vault exists
```

Get free testnet HSK for the **research agent wallet** (it pays gas) at https://faucet.hsk.xyz, and for your own browser wallet.

```bash
# 3. Web app (new Terminal tab)
cd ~/Documents/Godlyfiles/allowance/web
npm install && npm run dev      # open http://localhost:5173
```

In the app: **Set up** → HSK testnet → connect your wallet → check the rules → **Create my vault**. Your wallet asks you to sign each step. When it's done, copy the lines it shows into `agents/.env`, then restart the agents (`Ctrl+C`, `npm start`). Open the dashboard and press **Run research agent**.

Optional: put `ANTHROPIC_API_KEY=...` in `agents/.env` to have Claude read the rules (otherwise the built-in rule parser does).

## HSP: live vs simulated

`HSP_MODE=live` talks to HSP's Agentic Payment MCP server (`create_order → prepare_payment → sign EIP-712 → finalize_payment → submit_payment → query_payment`), exactly as HSP's guide (rev 2026-10-30) describes. HSP requires the machine running the agents to have its public IPv4 allowlisted by HSP Operations first (ask in the HSK developer Telegram).

Until then, `HSP_MODE=sim` runs a local stand-in with the same 8 tools, the same EIP-3009 `TransferWithAuthorization` signature and the same status names. It really settles on-chain with the test token, and everything it produces is labelled *simulated*.

## Networks

| | Chain ID | RPC | Explorer |
| --- | --- | --- | --- |
| HSK testnet | 133 | https://testnet.hsk.xyz | https://testnet-explorer.hsk.xyz |
| HSK mainnet | 177 | https://mainnet.hsk.xyz | https://hashkey.blockscout.com |
