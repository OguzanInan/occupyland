// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface ILand is IERC721 {
    function totalParcels() external view returns (uint256);
    function safeMint(address to, uint256 tokenId) external;
    function gameTransfer(address from, address to, uint256 tokenId) external;
}

/**
 * @title 占地游戏普通版（未加密）
 * - 购买空地
 * - 付费占领已被占领土地
 * - 每块地每天产生固定奖励，手动领取
 */
contract Game is Ownable {
    ILand public immutable land;
    IERC20 public immutable token;

    uint256 public constant REWARD_PER_DAY = 10 ether;

    // 定价：基础价与占领加价系数
    uint256 public basePrice = 100 ether;
    uint256 public takeoverMultiplierBps = 15000; // 150% (基点)

    mapping(uint256 => uint256) public lastClaimAt; // tokenId => timestamp

    event Bought(address indexed user, uint256 indexed tokenId, uint256 price);
    event TakenOver(address indexed user, uint256 indexed tokenId, uint256 price);
    event Claimed(address indexed user, uint256 indexed tokenId, uint256 amount);

    constructor(address land_, address token_) Ownable(msg.sender) {
        require(land_ != address(0) && token_ != address(0), "zero addr");
        land = ILand(land_);
        token = IERC20(token_);
    }

    function setBasePrice(uint256 price) external onlyOwner { basePrice = price; }
    function setTakeoverMultiplierBps(uint256 bps) external onlyOwner { require(bps>=10000, "bps<100%" ); takeoverMultiplierBps = bps; }

    function priceToBuy(uint256 tokenId) public view returns (uint256) {
        require(tokenId > 0 && tokenId <= land.totalParcels(), "invalid id");
        if (!_exists(tokenId)) return basePrice;
        return (basePrice * takeoverMultiplierBps) / 10000;
    }

    function buy(uint256 tokenId) external {
        require(tokenId > 0 && tokenId <= land.totalParcels(), "invalid id");
        require(!_exists(tokenId), "occupied");
        uint256 price = basePrice;
        _pay(msg.sender, price);
        // 需要确保 Land 的 owner 是本合约，否则将会 revert
        land.safeMint(msg.sender, tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        emit Bought(msg.sender, tokenId, price);
    }

    function takeover(uint256 tokenId) external {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken != msg.sender, "self");
        uint256 price = (basePrice * takeoverMultiplierBps) / 10000;
        _pay(msg.sender, price);
        _transferTo(ownerOfToken, msg.sender, tokenId);
        _resetClaimClock(tokenId);
        emit TakenOver(msg.sender, tokenId, price);
    }

    function claim(uint256 tokenId) public {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken == msg.sender, "not owner");
        uint256 pending = pendingReward(tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        require(token.transfer(msg.sender, pending), "transfer fail");
        emit Claimed(msg.sender, tokenId, pending);
    }

    function pendingReward(uint256 tokenId) public view returns (uint256) {
        uint256 last = lastClaimAt[tokenId];
        if (last == 0) return 0;
        uint256 daysPassed = (block.timestamp - last) / 1 days;
        return daysPassed * REWARD_PER_DAY;
    }

    // ===== internals =====
    function _exists(uint256 tokenId) internal view returns (bool) {
        // ERC721 没有公开 exists，因此尝试 ownerOf，失败则捕获
        try land.ownerOf(tokenId) returns (address ownerAddr) {
            return ownerAddr != address(0);
        } catch { return false; }
    }

    function _pay(address from, uint256 amount) internal {
        require(token.transferFrom(from, address(this), amount), "pay fail");
    }

    function _transferTo(address from, address to, uint256 tokenId) internal {
        // 强制占领：使用 Land 的 gameTransfer，由被授权的 minter 调用
        land.gameTransfer(from, to, tokenId);
    }

    function _resetClaimClock(uint256 tokenId) internal {
        lastClaimAt[tokenId] = block.timestamp;
    }
}


