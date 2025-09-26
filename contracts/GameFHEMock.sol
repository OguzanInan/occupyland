// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface ILandFHEMock is IERC721 {
    function totalParcels() external view returns (uint256);
    function safeMint(address to, uint256 tokenId) external;
    function gameTransfer(address from, address to, uint256 tokenId) external;
}

/**
 * @title GameFHE 的本地 Mock（无 FHEVM 环境）
 * - 与 GameFHE 函数签名保持一致：buy/takeover 接受 bytes32(模拟 externalEuint64) 与 bytes proof
 * - 忽略同态验证逻辑，仅做流程模拟，保证交易过程在链上真实执行
 * - 余额用明文 uint64 存储，并以 bytes32 形式返回，方便前端复用
 */
contract GameFHEMock is Ownable {
    ILandFHEMock public immutable land;

    uint64 public constant REWARD_PER_DAY = 10_000_000; // 10e6
    uint64 public constant BASE_PRICE = 100_000_000; // 100e6
    uint64 public constant TAKEOVER_MULTIPLIER_BPS = 15000; // 150%

    // 本地环境下也保持“链上为密文”的约束：存储 bytes32 作为密文表示
    mapping(address => bytes32) private _balances;
    mapping(uint256 => uint256) public lastClaimAt;

    event Bought(address indexed user, uint256 indexed tokenId);
    event TakenOver(address indexed user, uint256 indexed tokenId);
    event Claimed(address indexed user, uint256 indexed tokenId);

    constructor(address land_) Ownable(msg.sender) {
        require(land_ != address(0), "zero addr");
        land = ILandFHEMock(land_);
    }

    // ===== 同步 GameFHE 的接口签名 =====
    function buy(bytes32 _payAmount, uint256 tokenId, bytes calldata /*proof*/ ) external {
        require(tokenId > 0 && tokenId <= land.totalParcels(), "invalid id");
        require(!_exists(tokenId), "occupied");

        // 从密文读取本地明文（仅在本地链模拟），做比较并回写密文
        uint64 pay = _toUint64(_payAmount);
        require(pay >= BASE_PRICE, "insufficient encrypted amount");
        uint64 current = _toUint64(_balances[msg.sender]);
        uint64 next = current >= BASE_PRICE ? current - BASE_PRICE : 0;
        _balances[msg.sender] = bytes32(uint256(next));

        land.safeMint(msg.sender, tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        emit Bought(msg.sender, tokenId);
    }

    function takeover(bytes32 _payAmount, uint256 tokenId, bytes calldata /*proof*/ ) external {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken != msg.sender, "self");

        uint64 takeoverPrice = (uint64(BASE_PRICE) * TAKEOVER_MULTIPLIER_BPS) / 10000;
        uint64 pay = _toUint64(_payAmount);
        require(pay >= takeoverPrice, "insufficient encrypted amount");
        uint64 current = _toUint64(_balances[msg.sender]);
        uint64 next = current >= takeoverPrice ? current - takeoverPrice : 0;
        _balances[msg.sender] = bytes32(uint256(next));

        land.gameTransfer(ownerOfToken, msg.sender, tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        emit TakenOver(msg.sender, tokenId);
    }

    function claim(uint256 tokenId) external {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken == msg.sender, "not owner");

        uint256 last = lastClaimAt[tokenId];
        require(last > 0, "never claimed");
        uint256 daysPassed = (block.timestamp - last) / 1 days;
        lastClaimAt[tokenId] = block.timestamp;

        // 奖励在本地转为密文写回
        uint64 inc = uint64(daysPassed) * REWARD_PER_DAY;
        uint64 current = _toUint64(_balances[msg.sender]);
        uint64 next = current + inc;
        _balances[msg.sender] = bytes32(uint256(next));
        emit Claimed(msg.sender, tokenId);
    }

    // 视图：返回 bytes32 以兼容前端
    function getEncryptedBalance(address user) external view returns (bytes32) {
        return _balances[user];
    }

    // 兼容 GameFHE 的接口（本地 Mock 不做任何事情）
    function revealMyBalance() external pure returns (uint256 requestId) {
        return 0;
    }

    function onRevealBalance(uint256, bytes calldata, bytes calldata) external pure {}

    // ===== 工具 =====
    function _exists(uint256 tokenId) internal view returns (bool) {
        try land.ownerOf(tokenId) returns (address ownerAddr) { return ownerAddr != address(0); } catch { return false; }
    }

    function _toUint64(bytes32 b) private pure returns (uint64) {
        return uint64(uint256(b));
    }
}


