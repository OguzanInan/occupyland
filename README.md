## OccupyLand（占地游戏）

一个基于 ERC-721 地块与 ERC-20 代币的占地/强占玩法示例，提供普通版合约与同态加密（FHE）版合约，并配套前端示例与脚本。支持本地开发网络与 Sepolia 测试网两种使用方式。

### 主要特性
- 地块为 NFT（`Land.sol`），支持合约白名单铸造与强制转移（用于强占）。
- 普通版游戏（`Game.sol`）：
  - 购买空地（基础价）。
  - 付费强占已被占领的地块（基础价 × 150%）。
  - 持有地块按天产出固定奖励（默认 10 OLT/天），手动领取。
- FHE 版（`GameFHE.sol`）：
  - 用户支付金额、余额与奖励累计均以密文存储与运算；链上仅保存密文。
  - 前端需通过 Zama Relayer 进行加密与证明，合约侧同态验证。
  - 为便于本地开发，提供 `GameFHEMock.sol`（签名一致、流程模拟、无真实同态计算）。

---

## 合约一览
- `contracts/Land.sol`：ERC-721 地块合约
  - `setMinter(address,bool)` 授权游戏合约铸造/转移。
  - `safeMint(to, tokenId)` 白名单铸造；`gameTransfer(from,to,tokenId)` 白名单强制转移。
- `contracts/Token.sol`：ERC-20 代币 `GameToken (OLT)`
  - 18 位小数；仅 `owner` 可 `mint`（部署者初始为 owner）。
- `contracts/Game.sol`：普通版游戏逻辑
  - 常量：`REWARD_PER_DAY = 10 ether`；可调参数：`basePrice = 100 ether`，`takeoverMultiplierBps = 15000`。
  - `buy(tokenId)`、`takeover(tokenId)`、`claim(tokenId)`、`pendingReward(tokenId)`。
  - 注意：`buy/takeover` 前需用户先 `approve(Game, price)` 并持有足额 OLT。
- `contracts/GameFHE.sol`：FHE 版
  - 使用 `@fhevm/solidity` 的 `euint64/ebool` 做同态运算。
  - 金额精度为 1e6：`BASE_PRICE=100_000_000`（=100 OLT）、`REWARD_PER_DAY=10_000_000`（=10 OLT）。
  - `buy(externalEuint64 amount, uint256 tokenId, bytes proof)` 与 `takeover(externalEuint64, ...)` 接口在链上验证密文条件；`claim(tokenId)` 发放密文奖励。
  - `setCoprocessorConfig(...)`/`setCoprocessorConfigSepolia(...)` 配置 FHE 组件。
- `contracts/GameFHEMock.sol`：本地开发用的 Mock（接口与 `GameFHE` 一致，内部用明文模拟，存储为 `bytes32`）。

---

## 本地开发（Hardhat 本地链 31337）

本地网络使用 `GameFHEMock`，无需 Zama Relayer 与 FHEVM 环境。

1) 安装依赖并编译
```
npm i
npx hardhat compile
```

2) 启动本地链与部署
```
# 终端 A：启动节点（持久网络，chainId=31337）
npx hardhat node

# 终端 B：部署到本地链
npx hardhat run scripts/deploy.ts --network localhost
```
部署完成后会输出并写入 `deployments/local.json`，包括：`Land`、`GameToken`、`Game`、`GameFHE`（此时为 `GameFHEMock` 地址）。

3) 同步前端地址并运行
- 前端地址写在 `frontend/src/lib/contracts.ts` 的 `ADDRESSES["31337"]`。若与你的 `deployments/local.json` 不一致，请手动更新。
```
cd frontend
npm i
npm run dev
```

4) 发放测试代币与授权（示例）
```
npx hardhat console --network localhost

// 取部署产物地址（或读取 deployments/local.json）
const token = await ethers.getContractAt("GameToken", "<GameToken地址>");
const game = await ethers.getContractAt("Game", "<Game地址>");
const [owner, user] = await ethers.getSigners();

// owner 铸造并转给玩家
await token.connect(owner).mint(user.address, ethers.parseEther("10000"));

// 玩家授权 Game 支出
await token.connect(user).approve(await game.getAddress(), ethers.parseEther("1000000"));

// 购买地块 #1（价格默认 100 OLT）
await game.connect(user).buy(1);
```

5) 本地 FHE 流程说明
- 前端 hook `useRelayer` 在本地链会跳过 Relayer 初始化（返回 `null`），FHE 调用走 `GameFHEMock`，参数类型与 `GameFHE` 兼容，内部用明文模拟。

---

## 测试网（Sepolia 11155111）

Sepolia 部署与前端交互使用真实 FHE 流程：前端通过 Zama Relayer 加密，链上使用 `GameFHE`。

1) 配置环境变量（根目录 `.env`）
```
PRIVATE_KEY=0x你的私钥
SEPOLIA_RPC=https://sepolia.infura.io/v3/<KEY>   # 或其他 RPC
ETHERSCAN_API_KEY=<可选用于验证>

# 可选：FHE 组件地址（若使用脚本配置）
FHE_ACL=0x687820221192C5B662b25367F70076A37bc79b6c
FHE_COPROC=0x848B0066793BcC60346Da1F49049357399B8D595
FHE_ORACLE=0x33347831500F1e73f0ccCBb95c9f86B94d7b1123
FHE_KMS=0x1364cBBf2cDF5032C47d8226a6f6FBD2AFCDacAC
```

2) 编译与部署
```
npx hardhat compile
npm run deploy:sepolia
```
部署完成后地址会保存到 `deployments/sepolia.json`（示例文件已提供）。

3) 配置 FHE Coprocessor（二选一）
- 方式 A：运行脚本（使用 `.env` 中的地址）
```
npx hardhat run scripts/configureFHE.ts --network sepolia
```
- 方式 B：调用合约的 `setCoprocessorConfigSepolia(acl, coproc, kms)`，其 Oracle 地址使用内置常量。

4) 前端接入
- 更新 `frontend/src/lib/contracts.ts` 中 `ADDRESSES["11155111"]` 为你实际部署的地址。
- 运行前端：
```
cd frontend
npm i
npm run dev
```
- 前端会初始化 Zama Relayer（使用 `public/tfhe_bg.wasm` 与 `public/kms_lib_bg.wasm`），并对支付金额等进行加密后再发送交易。

5) OLT 代币与授权
- 部署脚本已向部署者铸造 1,000,000 OLT，并向 `Game` 注入 500,000 OLT 作为奖励池。
- 玩家购买/强占前需持有 OLT 并对 `Game` 执行 `approve`。部署者可再次 `mint` 并转给玩家地址。

---

## 金额与精度差异（普通版 vs FHE 版）
- 普通版 `Game.sol` 按 ERC-20 18 位小数计价：
  - 基础价 `basePrice = 100 ether`（=100 OLT）。
  - 每日奖励 `REWARD_PER_DAY = 10 ether`。
- FHE 版 `GameFHE.sol` 采用 1e6 精度的 `uint64` 明文常量（链上存密文）：
  - `BASE_PRICE = 100_000_000`（=100 OLT）。
  - `REWARD_PER_DAY = 10_000_000`（=10 OLT）。
- 前端在 Sepolia 会通过 Relayer 进行加密与证明构造，开发者无需手动构造 `externalEuint64`。

---

## 部署产物与前端地址
- 脚本会将部署信息写入 `deployments/<network>.json`：
  - 本地：`deployments/local.json`
  - 测试网：`deployments/sepolia.json`
- 前端使用的静态地址文件：`frontend/src/lib/contracts.ts`
  - 请将上述部署文件中的地址同步到此文件的对应 `chainId` 项（`31337`/`11155111`）。

---

## 常见问题（FAQ）
- 购买/强占失败，提示 `pay fail` 或 `transferFrom` 失败？
  - 确认玩家钱包持有足额 OLT，并已对 `Game` 执行 `approve(Game, 金额)`。
- `safeMint`/`gameTransfer` 提示 `not minter`？
  - 部署脚本已为 `Game` 与 `GameFHE/Mock` 设置了 `Land` 的 minter 权限。若使用自定义部署流程，请调用 `Land.setMinter(地址, true)`。
- 本地前端报 Relayer 初始化错误？
  - 本地链无需 Relayer，`useRelayer` 会自动跳过；此错误可忽略。
- FHE 解密查询如何用？
  - 可调用 `revealMyBalance()` 触发解密请求；演示中仅做签名校验与回调占位，前端可监听事件或扩展存储。

---

## 脚本与命令速查
```
# 编译
npx hardhat compile

# 本地链部署
npx hardhat node
npx hardhat run scripts/deploy.ts --network localhost

# Sepolia 部署
npm run deploy:sepolia

# 配置 FHE（Sepolia）
npx hardhat run scripts/configureFHE.ts --network sepolia
```

---

## 许可
本项目采用 MIT 许可协议。

