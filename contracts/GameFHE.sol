// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64, ebool, externalEbool} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";
import {SepoliaZamaOracleAddress} from "@zama-fhe/oracle-solidity/address/ZamaOracleAddress.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface ILandFHE is IERC721 {
    function totalParcels() external view returns (uint256);
    function safeMint(address to, uint256 tokenId) external;
    function gameTransfer(address from, address to, uint256 tokenId) external;
}

/**
 * @title 占地游戏 FHE 版
 * - 用户在前端用公钥加密（Relayer/客户端生成 proof），链上使用同态操作
 * - 价格、奖励等在链上用明文常量，但所有用户输入、余额与领取累计均为密文
 */
contract GameFHE is Ownable {
    ILandFHE public immutable land;

    // 使用 1e18 代币精度，但常量需在 uint64 范围内。定义为 1e6 基数，前端以相同精度处理。
    uint64 public constant REWARD_PER_DAY = 10_000_000; // 10e6
    uint64 public constant BASE_PRICE = 100_000_000; // 100e6
    uint64 public constant TAKEOVER_MULTIPLIER_BPS = 15000; // 150%

    struct Balance { euint64 enc; }
    mapping(address => Balance) private _balances; // 游戏内代币（密文）
    mapping(uint256 => uint256) public lastClaimAt;

    event Bought(address indexed user, uint256 indexed tokenId);
    event TakenOver(address indexed user, uint256 indexed tokenId);
    event Claimed(address indexed user, uint256 indexed tokenId);

    constructor(address land_) Ownable(msg.sender) {
        require(land_ != address(0), "zero addr");
        land = ILandFHE(land_);
    }

    // ============ 密文输入接口 ============
    // 购买：_payAmount 为密文，需 >= BASE_PRICE
    function buy(externalEuint64 _payAmount, uint256 tokenId, bytes calldata proof) external {
        require(tokenId > 0 && tokenId <= land.totalParcels(), "invalid id");
        require(!_exists(tokenId), "occupied");

        euint64 payAmount = FHE.fromExternal(_payAmount, proof);
        ebool ok = FHE.ge(payAmount, FHE.asEuint64(BASE_PRICE));
        euint64 actual = FHE.select(ok, FHE.asEuint64(BASE_PRICE), FHE.asEuint64(0));

        _balances[msg.sender].enc = FHE.sub(_balances[msg.sender].enc, actual);
        _authorize(_balances[msg.sender].enc);

        land.safeMint(msg.sender, tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        emit Bought(msg.sender, tokenId);
    }

    // 占领：_payAmount 为密文，需 >= BASE_PRICE * 150%
    function takeover(externalEuint64 _payAmount, uint256 tokenId, bytes calldata proof) external {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken != msg.sender, "self");

        uint64 takeoverPrice = (uint64(BASE_PRICE) * TAKEOVER_MULTIPLIER_BPS) / 10000;
        euint64 payAmount = FHE.fromExternal(_payAmount, proof);
        ebool ok = FHE.ge(payAmount, FHE.asEuint64(takeoverPrice));
        euint64 actual = FHE.select(ok, FHE.asEuint64(takeoverPrice), FHE.asEuint64(0));

        _balances[msg.sender].enc = FHE.sub(_balances[msg.sender].enc, actual);
        _authorize(_balances[msg.sender].enc);
        land.gameTransfer(ownerOfToken, msg.sender, tokenId);
        lastClaimAt[tokenId] = block.timestamp;
        emit TakenOver(msg.sender, tokenId);
    }

    // 领取奖励：根据 lastClaimAt 计算天数，铸入密文余额
    function claim(uint256 tokenId) external {
        require(_exists(tokenId), "not minted");
        address ownerOfToken = land.ownerOf(tokenId);
        require(ownerOfToken == msg.sender, "not owner");

        uint256 last = lastClaimAt[tokenId];
        require(last > 0, "never claimed");
        uint256 daysPassed = (block.timestamp - last) / 1 days;
        lastClaimAt[tokenId] = block.timestamp;

        euint64 inc = FHE.asEuint64(uint64(daysPassed) * REWARD_PER_DAY);
        _balances[msg.sender].enc = FHE.add(_balances[msg.sender].enc, inc);
        _authorize(_balances[msg.sender].enc);
        emit Claimed(msg.sender, tokenId);
    }

    // ============ 视图/解密请求 ============
    function getEncryptedBalance(address user) external view returns (euint64) {
        return _balances[user].enc;
    }

    function revealMyBalance() external returns (uint256 requestId) {
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(_balances[msg.sender].enc);
        return FHE.requestDecryption(cts, this.onRevealBalance.selector);
    }

    function onRevealBalance(uint256 requestId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        FHE.checkSignatures(requestId, cleartexts, decryptionProof);
        // 此处可发事件或记录明文供前端拉取
    }

    // ============ 工具 ============
    function _exists(uint256 tokenId) internal view returns (bool) {
        try land.ownerOf(tokenId) returns (address ownerAddr) { return ownerAddr != address(0); } catch { return false; }
    }

    function _authorize(euint64 v) internal {
        FHE.allowThis(v);
        FHE.allow(v, msg.sender);
    }

    // 允许在部署/初始化时由外部管理者设置 Coprocessor config（如需）
    // 注意：生产中建议在构造中调用 Zama 提供的 Config 或在部署后单次设置
    function setCoprocessorConfig(
        address acl,
        address coprocessor,
        address oracle,
        address kmsVerifier
    ) external onlyOwner {
        FHE.setCoprocessor(CoprocessorConfig({
            ACLAddress: acl,
            CoprocessorAddress: coprocessor,
            DecryptionOracleAddress: oracle,
            KMSVerifierAddress: kmsVerifier
        }));
    }

    // 使用 Zama 提供的 Sepolia 预言机地址，其他三项由参数覆盖
    function setCoprocessorConfigSepolia(
        address acl,
        address coprocessor,
        address kmsVerifier
    ) external onlyOwner {
        FHE.setCoprocessor(CoprocessorConfig({
            ACLAddress: acl,
            CoprocessorAddress: coprocessor,
            DecryptionOracleAddress: SepoliaZamaOracleAddress,
            KMSVerifierAddress: kmsVerifier
        }));
    }
}


