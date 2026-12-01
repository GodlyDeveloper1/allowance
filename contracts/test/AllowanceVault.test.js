const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const usd = (n) => ethers.parseUnits(String(n), 6);
const V = { OK: 0, NEEDS_APPROVAL: 1, OVER_PER_PAYMENT: 2, OVER_DAILY: 3, PAYEE_NOT_ALLOWED: 4, EXPIRED: 5, PAUSED: 6, LOW_BALANCE: 7 };
const CART = ethers.id("cart-1");
const DATA_API = ethers.id("data-api");

// "Up to $20 a day on data APIs, max $2 per call, only verified agents, ask me above $10."
async function deploy() {
  const [owner, agent, dataAgent, stranger] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const policy = { dailyCap: usd(20), perPaymentCap: usd(2), approvalThreshold: usd(10), expiresAt: 0, anyPayee: false };
  const vault = await (await ethers.getContractFactory("AllowanceVault")).deploy(
    await usdc.getAddress(), agent.address, policy, ethers.id("rules"), "ipfs://rules"
  );
  await vault.setCategory(DATA_API, true);
  await vault.setPayee(dataAgent.address, false, DATA_API); // allowed through its category
  await usdc.mint(owner.address, usd(100));
  await usdc.approve(await vault.getAddress(), usd(100));
  await vault.deposit(usd(50));
  return { owner, agent, dataAgent, stranger, usdc, vault };
}

// Pay `n` times: straight release while inside policy, owner approval once past the ask-me line.
async function pay(vault, owner, agent, payee, amount, n) {
  for (let i = 0; i < n; i++) {
    const cart = ethers.id("pay" + i + ":" + Math.random());
    const v = Number(await vault.check(payee, amount));
    if (v === V.OK) { await vault.connect(agent).release(payee, amount, cart); continue; }
    await vault.connect(agent).requestApproval(payee, amount, cart);
    const id = await vault.requestCount();
    await vault.connect(owner).approve(id);
    await vault.connect(agent).releaseApproved(id);
  }
}

describe("AllowanceVault", () => {
  it("releases a payment inside policy to the agent wallet and records it", async () => {
    const { agent, dataAgent, usdc, vault } = await loadFixture(deploy);
    expect(await vault.check(dataAgent.address, usd(1))).to.equal(V.OK);
    await expect(vault.connect(agent).release(dataAgent.address, usd(1), CART))
      .to.emit(vault, "Released").withArgs(1, dataAgent.address, usd(1), CART, 0);
    expect(await usdc.balanceOf(agent.address)).to.equal(usd(1));
    expect(await vault.spentToday()).to.equal(usd(1));
    expect(await vault.remainingToday()).to.equal(usd(19));
  });

  it("only the agent can release", async () => {
    const { stranger, dataAgent, vault } = await loadFixture(deploy);
    await expect(vault.connect(stranger).release(dataAgent.address, usd(1), CART)).to.be.revertedWithCustomError(vault, "NotAgent");
  });

  it("returns each verdict correctly", async () => {
    const { owner, agent, dataAgent, stranger, vault } = await loadFixture(deploy);
    expect(await vault.check(dataAgent.address, usd(3))).to.equal(V.OVER_PER_PAYMENT);
    expect(await vault.check(stranger.address, usd(1))).to.equal(V.PAYEE_NOT_ALLOWED);
    expect(await vault.check(dataAgent.address, usd(60))).to.equal(V.LOW_BALANCE);
    await pay(vault, owner, agent, dataAgent.address, usd(1.5), 6); // $9
    expect(await vault.check(dataAgent.address, usd(1))).to.equal(V.OK); // lands exactly on $10
    expect(await vault.check(dataAgent.address, usd(1.5))).to.equal(V.NEEDS_APPROVAL); // would be $10.50
    await vault.connect(owner).setPaused(true);
    expect(await vault.check(dataAgent.address, usd(1))).to.equal(V.PAUSED);
  });

  it("blocks with the reason when a payment is outside policy", async () => {
    const { agent, stranger, vault } = await loadFixture(deploy);
    await expect(vault.connect(agent).release(stranger.address, usd(1), CART))
      .to.be.revertedWithCustomError(vault, "PolicyViolation").withArgs(V.PAYEE_NOT_ALLOWED);
    await expect(vault.connect(agent).reportBlocked(stranger.address, usd(1), CART))
      .to.emit(vault, "Blocked").withArgs(stranger.address, usd(1), V.PAYEE_NOT_ALLOWED, CART);
  });

  it("past the ask-me line every payment needs the owner", async () => {
    const { owner, agent, dataAgent, vault } = await loadFixture(deploy);
    await pay(vault, owner, agent, dataAgent.address, usd(1.5), 6); // $9, no approvals
    expect(await vault.requestCount()).to.equal(0);
    await expect(vault.connect(agent).release(dataAgent.address, usd(1.5), CART))
      .to.be.revertedWithCustomError(vault, "PolicyViolation").withArgs(V.NEEDS_APPROVAL);
    await expect(vault.connect(agent).requestApproval(dataAgent.address, usd(1.5), CART))
      .to.emit(vault, "ApprovalRequested").withArgs(1, dataAgent.address, usd(1.5), V.NEEDS_APPROVAL, CART);
  });

  it("demo story: hits daily cap, blocked, asks owner, approved, pays", async () => {
    const { owner, agent, dataAgent, usdc, vault } = await loadFixture(deploy);
    await pay(vault, owner, agent, dataAgent.address, usd(1.5), 12); // $18
    await pay(vault, owner, agent, dataAgent.address, usd(1), 1); // $19
    expect(await vault.spentToday()).to.equal(usd(19));
    expect(await vault.check(dataAgent.address, usd(1.5))).to.equal(V.OVER_DAILY);
    await expect(vault.connect(agent).release(dataAgent.address, usd(1.5), CART))
      .to.be.revertedWithCustomError(vault, "PolicyViolation").withArgs(V.OVER_DAILY);

    const before = await vault.requestCount();
    await expect(vault.connect(agent).requestApproval(dataAgent.address, usd(1.5), CART))
      .to.emit(vault, "ApprovalRequested").withArgs(before + 1n, dataAgent.address, usd(1.5), V.OVER_DAILY, CART);
    const id = before + 1n;
    await expect(vault.connect(agent).releaseApproved(id)).to.be.revertedWithCustomError(vault, "BadRequest");

    await expect(vault.connect(owner).approve(id)).to.emit(vault, "ApprovalDecided").withArgs(id, true);
    await expect(vault.connect(agent).releaseApproved(id)).to.emit(vault, "Released");
    expect(await vault.spentToday()).to.equal(usd(20.5));
    expect(await usdc.balanceOf(agent.address)).to.equal(usd(20.5));
    await expect(vault.connect(agent).releaseApproved(id)).to.be.revertedWithCustomError(vault, "BadRequest"); // single use
  });

  it("owner can deny; denied requests can't be spent", async () => {
    const { owner, agent, dataAgent, vault } = await loadFixture(deploy);
    await vault.connect(agent).requestApproval(dataAgent.address, usd(3), CART);
    await vault.connect(owner).deny(1);
    await expect(vault.connect(agent).releaseApproved(1)).to.be.revertedWithCustomError(vault, "BadRequest");
    await expect(vault.connect(owner).approve(1)).to.be.revertedWithCustomError(vault, "BadRequest");
  });

  it("can't request approval for a payment that is already allowed", async () => {
    const { agent, dataAgent, vault } = await loadFixture(deploy);
    await expect(vault.connect(agent).requestApproval(dataAgent.address, usd(1), CART)).to.be.revertedWithCustomError(vault, "BadRequest");
  });

  it("hard blocks can't be escalated, and still apply after approval", async () => {
    const { owner, agent, dataAgent, stranger, vault } = await loadFixture(deploy);
    await expect(vault.connect(agent).requestApproval(stranger.address, usd(1), CART))
      .to.be.revertedWithCustomError(vault, "NotEscalable").withArgs(V.PAYEE_NOT_ALLOWED);
    await vault.connect(agent).requestApproval(dataAgent.address, usd(3), CART);
    await vault.connect(owner).approve(1);
    await vault.connect(owner).setPaused(true);
    await expect(vault.connect(agent).releaseApproved(1)).to.be.revertedWithCustomError(vault, "PolicyViolation").withArgs(V.PAUSED);
  });

  it("approval requests expire after an hour", async () => {
    const { owner, agent, dataAgent, vault } = await loadFixture(deploy);
    await vault.connect(agent).requestApproval(dataAgent.address, usd(3), CART);
    await time.increase(3601);
    await expect(vault.connect(owner).approve(1)).to.be.revertedWithCustomError(vault, "BadRequest");
  });

  it("policy expiry blocks spending", async () => {
    const { owner, agent, dataAgent, vault } = await loadFixture(deploy);
    const exp = (await time.latest()) + 100;
    await vault.connect(owner).setPolicy({ dailyCap: usd(20), perPaymentCap: usd(2), approvalThreshold: 0, expiresAt: exp, anyPayee: false }, ethers.id("r2"), "ipfs://r2");
    await time.increaseTo(exp);
    await expect(vault.connect(agent).release(dataAgent.address, usd(1), CART)).to.be.revertedWithCustomError(vault, "PolicyViolation").withArgs(V.EXPIRED);
  });

  it("the daily cap and ask-me line reset at the next UTC day", async () => {
    const { owner, agent, dataAgent, vault } = await loadFixture(deploy);
    await pay(vault, owner, agent, dataAgent.address, usd(1.5), 13);
    expect(await vault.check(dataAgent.address, usd(1.5))).to.equal(V.OVER_DAILY);
    await time.increase(86400);
    expect(await vault.check(dataAgent.address, usd(1.5))).to.equal(V.OK);
    expect(await vault.spentToday()).to.equal(0);
  });

  it("settle attaches the HSP receipt once", async () => {
    const { agent, dataAgent, vault } = await loadFixture(deploy);
    await vault.connect(agent).release(dataAgent.address, usd(1), CART);
    const tx = ethers.id("hsp-tx");
    await expect(vault.connect(agent).settle(1, tx)).to.emit(vault, "Settled").withArgs(1, tx);
    expect((await vault.payments(1)).receipt).to.equal(tx);
    await expect(vault.connect(agent).settle(1, tx)).to.be.revertedWithCustomError(vault, "BadPayment");
  });

  it("refund returns money and credits the day's spend", async () => {
    const { agent, dataAgent, usdc, vault } = await loadFixture(deploy);
    await vault.connect(agent).release(dataAgent.address, usd(2), CART);
    await usdc.connect(agent).approve(await vault.getAddress(), usd(2));
    await expect(vault.connect(agent).refund(1)).to.emit(vault, "Refunded").withArgs(1, usd(2));
    expect(await vault.spentToday()).to.equal(0);
    expect(await vault.balance()).to.equal(usd(50));
    await expect(vault.connect(agent).settle(1, CART)).to.be.revertedWithCustomError(vault, "BadPayment");
  });

  it("allow-listed payee works without a category; anyPayee opens everything", async () => {
    const { owner, agent, stranger, vault } = await loadFixture(deploy);
    await vault.connect(owner).setPayee(stranger.address, true, ethers.ZeroHash);
    expect(await vault.check(stranger.address, usd(1))).to.equal(V.OK);
    await vault.connect(owner).setPayee(stranger.address, false, ethers.ZeroHash);
    expect(await vault.check(stranger.address, usd(1))).to.equal(V.PAYEE_NOT_ALLOWED);
    await vault.connect(owner).setPolicy({ dailyCap: usd(20), perPaymentCap: usd(2), approvalThreshold: 0, expiresAt: 0, anyPayee: true }, ethers.id("r3"), "ipfs://r3");
    expect(await vault.check(stranger.address, usd(1))).to.equal(V.OK);
    await vault.connect(agent).release(stranger.address, usd(1), CART);
  });

  it("only the owner can change policy, decide, pause or withdraw", async () => {
    const { agent, vault } = await loadFixture(deploy);
    const p = { dailyCap: 1, perPaymentCap: 1, approvalThreshold: 0, expiresAt: 0, anyPayee: true };
    await expect(vault.connect(agent).setPolicy(p, ethers.ZeroHash, "")).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    await expect(vault.connect(agent).approve(1)).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    await expect(vault.connect(agent).setPaused(true)).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    await expect(vault.connect(agent).withdraw(agent.address, 1)).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
  });

  it("owner can withdraw and swap the agent key", async () => {
    const { owner, stranger, dataAgent, usdc, vault } = await loadFixture(deploy);
    await vault.connect(owner).withdraw(owner.address, usd(10));
    expect(await usdc.balanceOf(owner.address)).to.equal(usd(60));
    await vault.connect(owner).setAgent(stranger.address);
    await vault.connect(stranger).release(dataAgent.address, usd(1), CART);
  });
});
