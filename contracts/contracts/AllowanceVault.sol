// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title AllowanceVault — a spending limit for an AI agent
/// @notice The owner's stablecoin stays in this vault. The agent's hot wallet
///         can only pull money out one payment at a time, and only inside the
///         owner's policy. The agent then pays through HSP (EIP-3009) from its
///         hot wallet, so even a compromised agent can never move more than the
///         policy lets the vault release.
contract AllowanceVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ─── Types ──────────────────────────────────────────────────────────────

    /// Result of a policy check. 0 = allowed. 1–3 can be escalated to the owner.
    /// 4–7 are hard blocks that no approval can override.
    enum Verdict {
        OK, // 0
        NEEDS_APPROVAL, // 1 today's spend would pass the owner's "ask me" line
        OVER_PER_PAYMENT, // 2 above the per-payment cap
        OVER_DAILY, // 3 would exceed today's cap
        PAYEE_NOT_ALLOWED, // 4 counterparty not allowed (address or category)
        EXPIRED, // 5 policy has expired
        PAUSED, // 6 owner paused spending
        LOW_BALANCE // 7 vault can't cover it
    }

    struct Policy {
        uint128 dailyCap; // token units per UTC day
        uint128 perPaymentCap; // token units per payment
        uint128 approvalThreshold; // once today's spend would pass this, each payment needs the owner (0 = never ask)
        uint64 expiresAt; // unix seconds (0 = never)
        bool anyPayee; // true = no counterparty restriction
    }

    enum PaymentStatus {
        None,
        Released, // money moved to the agent wallet, HSP payment in flight
        Settled, // HSP reported payment-safe / payment-finalized
        Refunded // payment failed, money returned to the vault
    }

    struct Payment {
        address payee;
        uint128 amount;
        uint64 day;
        PaymentStatus status;
        bytes32 cartHash; // HSP cart_hash this release is bound to
        bytes32 receipt; // HSP settlement tx hash, set on settle
    }

    enum RequestStatus {
        None,
        Pending,
        Approved,
        Denied,
        Used
    }

    struct ApprovalRequest {
        address payee;
        uint128 amount;
        uint64 expiresAt;
        Verdict reason;
        RequestStatus status;
        bytes32 cartHash;
    }

    // ─── State ──────────────────────────────────────────────────────────────

    IERC20 public immutable token;
    address public agent;
    bool public paused;

    Policy public policy;
    /// keccak256 of the owner's plain-English rules + compiled JSON; text lives at policyURI.
    bytes32 public policyHash;
    string public policyURI;

    mapping(address => bool) public payeeAllowed;
    mapping(bytes32 => bool) public categoryAllowed;
    mapping(address => bytes32) public payeeCategory; // e.g. keccak256("data-api")

    mapping(uint64 => uint256) public spentOn; // day => amount released (net of refunds)

    uint256 public paymentCount;
    mapping(uint256 => Payment) public payments;

    uint256 public requestCount;
    mapping(uint256 => ApprovalRequest) public requests;

    /// How long an approval request stays open.
    uint64 public constant REQUEST_TTL = 1 hours;

    // ─── Events (the web app's feed reads these) ────────────────────────────

    event PolicySet(Policy policy, bytes32 policyHash, string policyURI);
    event PayeeSet(address indexed payee, bool allowed, bytes32 category);
    event CategorySet(bytes32 indexed category, bool allowed);
    event AgentSet(address indexed agent);
    event Paused(bool paused);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

    event Released(
        uint256 indexed paymentId, address indexed payee, uint256 amount, bytes32 cartHash, uint256 requestId
    );
    event Settled(uint256 indexed paymentId, bytes32 receipt);
    event Refunded(uint256 indexed paymentId, uint256 amount);
    event Blocked(address indexed payee, uint256 amount, Verdict reason, bytes32 cartHash);
    event ApprovalRequested(
        uint256 indexed requestId, address indexed payee, uint256 amount, Verdict reason, bytes32 cartHash
    );
    event ApprovalDecided(uint256 indexed requestId, bool approved);

    // ─── Errors ─────────────────────────────────────────────────────────────

    error NotAgent();
    error PolicyViolation(Verdict reason);
    error NotEscalable(Verdict reason);
    error BadRequest();
    error BadPayment();
    error ZeroAddress();

    modifier onlyAgent() {
        if (msg.sender != agent) revert NotAgent();
        _;
    }

    constructor(IERC20 token_, address agent_, Policy memory policy_, bytes32 policyHash_, string memory policyURI_)
        Ownable(msg.sender)
    {
        if (address(token_) == address(0) || agent_ == address(0)) revert ZeroAddress();
        token = token_;
        agent = agent_;
        policy = policy_;
        policyHash = policyHash_;
        policyURI = policyURI_;
        emit AgentSet(agent_);
        emit PolicySet(policy_, policyHash_, policyURI_);
    }

    // ─── Views ──────────────────────────────────────────────────────────────

    function today() public view returns (uint64) {
        return uint64(block.timestamp / 1 days);
    }

    function spentToday() external view returns (uint256) {
        return spentOn[today()];
    }

    function remainingToday() public view returns (uint256) {
        uint256 s = spentOn[today()];
        return s >= policy.dailyCap ? 0 : policy.dailyCap - s;
    }

    function balance() public view returns (uint256) {
        return token.balanceOf(address(this));
    }

    function isPayeeAllowed(address payee) public view returns (bool) {
        if (policy.anyPayee || payeeAllowed[payee]) return true;
        bytes32 c = payeeCategory[payee];
        return c != bytes32(0) && categoryAllowed[c];
    }

    /// Hard blocks first, then limits. The agent calls this before every payment.
    function check(address payee, uint256 amount) public view returns (Verdict) {
        Verdict hard = _hardCheck(payee, amount);
        if (hard != Verdict.OK) return hard;
        if (amount > policy.perPaymentCap) return Verdict.OVER_PER_PAYMENT;
        uint256 projected = spentOn[today()] + amount;
        if (projected > policy.dailyCap) return Verdict.OVER_DAILY;
        if (policy.approvalThreshold != 0 && projected > policy.approvalThreshold) return Verdict.NEEDS_APPROVAL;
        return Verdict.OK;
    }

    function _hardCheck(address payee, uint256 amount) internal view returns (Verdict) {
        if (paused) return Verdict.PAUSED;
        if (policy.expiresAt != 0 && block.timestamp >= policy.expiresAt) return Verdict.EXPIRED;
        if (!isPayeeAllowed(payee)) return Verdict.PAYEE_NOT_ALLOWED;
        if (amount > balance()) return Verdict.LOW_BALANCE;
        return Verdict.OK;
    }

    // ─── Agent actions ──────────────────────────────────────────────────────

    /// Pull exactly `amount` to the agent wallet for one HSP payment. Reverts outside policy.
    function release(address payee, uint256 amount, bytes32 cartHash)
        external
        onlyAgent
        nonReentrant
        returns (uint256 paymentId)
    {
        Verdict v = check(payee, amount);
        if (v != Verdict.OK) revert PolicyViolation(v);
        return _release(payee, amount, cartHash, 0);
    }

    /// Record a blocked attempt on-chain (so the feed shows it) without moving money.
    function reportBlocked(address payee, uint256 amount, bytes32 cartHash) external onlyAgent {
        Verdict v = check(payee, amount);
        if (v == Verdict.OK) revert BadRequest();
        emit Blocked(payee, amount, v, cartHash);
    }

    /// Ask the owner to allow a payment that breaks a soft limit (threshold, per-payment, daily).
    function requestApproval(address payee, uint256 amount, bytes32 cartHash)
        external
        onlyAgent
        returns (uint256 requestId)
    {
        Verdict v = check(payee, amount);
        if (v == Verdict.OK) revert BadRequest();
        if (uint8(v) > uint8(Verdict.OVER_DAILY)) revert NotEscalable(v);
        requestId = ++requestCount;
        requests[requestId] = ApprovalRequest({
            payee: payee,
            amount: uint128(amount),
            expiresAt: uint64(block.timestamp) + REQUEST_TTL,
            reason: v,
            status: RequestStatus.Pending,
            cartHash: cartHash
        });
        emit ApprovalRequested(requestId, payee, amount, v, cartHash);
    }

    /// Spend an owner-approved request. Hard blocks still apply.
    function releaseApproved(uint256 requestId) external onlyAgent nonReentrant returns (uint256 paymentId) {
        ApprovalRequest storage r = requests[requestId];
        if (r.status != RequestStatus.Approved || block.timestamp >= r.expiresAt) revert BadRequest();
        Verdict hard = _hardCheck(r.payee, r.amount);
        if (hard != Verdict.OK) revert PolicyViolation(hard);
        r.status = RequestStatus.Used;
        return _release(r.payee, r.amount, r.cartHash, requestId);
    }

    /// Attach the HSP settlement receipt (tx hash) once HSP reports payment-safe / finalized.
    function settle(uint256 paymentId, bytes32 receipt) external onlyAgent {
        Payment storage p = payments[paymentId];
        if (p.status != PaymentStatus.Released) revert BadPayment();
        p.status = PaymentStatus.Settled;
        p.receipt = receipt;
        emit Settled(paymentId, receipt);
    }

    /// HSP payment failed: the agent returns the money (approve first) and the day's spend is credited back.
    function refund(uint256 paymentId) external onlyAgent nonReentrant {
        Payment storage p = payments[paymentId];
        if (p.status != PaymentStatus.Released) revert BadPayment();
        p.status = PaymentStatus.Refunded;
        spentOn[p.day] -= p.amount;
        token.safeTransferFrom(msg.sender, address(this), p.amount);
        emit Refunded(paymentId, p.amount);
    }

    function _release(address payee, uint256 amount, bytes32 cartHash, uint256 requestId)
        internal
        returns (uint256 paymentId)
    {
        uint64 d = today();
        spentOn[d] += amount;
        paymentId = ++paymentCount;
        payments[paymentId] = Payment({
            payee: payee,
            amount: uint128(amount),
            day: d,
            status: PaymentStatus.Released,
            cartHash: cartHash,
            receipt: bytes32(0)
        });
        token.safeTransfer(agent, amount);
        emit Released(paymentId, payee, amount, cartHash, requestId);
    }

    // ─── Owner actions ──────────────────────────────────────────────────────

    function approve(uint256 requestId) external onlyOwner {
        _decide(requestId, true);
    }

    function deny(uint256 requestId) external onlyOwner {
        _decide(requestId, false);
    }

    function _decide(uint256 requestId, bool ok) internal {
        ApprovalRequest storage r = requests[requestId];
        if (r.status != RequestStatus.Pending || block.timestamp >= r.expiresAt) revert BadRequest();
        r.status = ok ? RequestStatus.Approved : RequestStatus.Denied;
        emit ApprovalDecided(requestId, ok);
    }

    function setPolicy(Policy calldata p, bytes32 policyHash_, string calldata policyURI_) external onlyOwner {
        policy = p;
        policyHash = policyHash_;
        policyURI = policyURI_;
        emit PolicySet(p, policyHash_, policyURI_);
    }

    function setPayee(address payee, bool allowed, bytes32 category) external onlyOwner {
        payeeAllowed[payee] = allowed;
        payeeCategory[payee] = category;
        emit PayeeSet(payee, allowed, category);
    }

    function setCategory(bytes32 category, bool allowed) external onlyOwner {
        categoryAllowed[category] = allowed;
        emit CategorySet(category, allowed);
    }

    function setAgent(address agent_) external onlyOwner {
        if (agent_ == address(0)) revert ZeroAddress();
        agent = agent_;
        emit AgentSet(agent_);
    }

    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit Paused(p);
    }

    /// Owner funds the vault (approve first). Plain transfers to the vault also work.
    function deposit(uint256 amount) external {
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    function withdraw(address to, uint256 amount) external onlyOwner nonReentrant {
        token.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }
}
