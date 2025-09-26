import { ethers } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  // ===== 从环境变量读取参数（支持 PowerShell $env:XXX）=====
  const ENV = process.env as Record<string, string | undefined>;
  const provider = ethers.provider;

  // 账户选择优先级：DEPLOYER_PRIVATE_KEY > LOCAL_PRIVATE_KEY > MNEMONIC(+ACCOUNT_INDEX) > hardhat 默认
  const DEPLOYER_PK = (ENV.DEPLOYER_PRIVATE_KEY || ENV.LOCAL_PRIVATE_KEY || "").trim();
  const MNEMONIC = (ENV.MNEMONIC || ENV.SEED_PHRASE || "").trim();
  const ACCOUNT_INDEX = Number((ENV.ACCOUNT_INDEX || "0").trim() || "0");

  // 部署参数
  const totalParcels = Number((ENV.LAND_TOTAL || ENV.TOTAL_PARCELS || "1000").trim());
  const baseURI = (ENV.LAND_BASE_URI || ENV.BASE_URI || "https://example.com/metadata/").trim();

  // 代币初始化：铸给部署者与注入奖励池
  const initialMintToDeployer = (ENV.OLT_MINT_TO_DEPLOYER || ENV.MINT_TO_DEPLOYER || "1000000").trim();
  const fundGameRewardPool = (ENV.OLT_FUND_GAME || ENV.FUND_GAME || "500000").trim();

  // Game 参数（可选）
  const basePriceOLT = (ENV.GAME_BASE_PRICE_OLT || ENV.BASE_PRICE_OLT || "").trim(); // 为空则不改
  const takeoverBpsStr = (ENV.GAME_TAKEOVER_BPS || "").trim(); // 为空则不改
  const takeoverBps = takeoverBpsStr ? Number(takeoverBpsStr) : undefined;

  // FHE 版本选择
  const useMockFHE = ((ENV.USE_MOCK_FHE || "").trim().toLowerCase() === "1") || ((ENV.USE_MOCK_FHE || "").trim().toLowerCase() === "true");

  // ===== 选择部署者 =====
  let deployer: any;
  if (DEPLOYER_PK) {
    deployer = new (ethers as any).Wallet(DEPLOYER_PK, provider);
  } else if (MNEMONIC) {
    const pathDerive = `m/44'/60'/0'/0/${Number.isFinite(ACCOUNT_INDEX) ? ACCOUNT_INDEX : 0}`;
    const hd = (ethers as any).Wallet.fromPhrase(MNEMONIC, pathDerive);
    deployer = hd.connect(provider);
  } else {
    [deployer] = await ethers.getSigners();
  }

  // 若在本地链且余额不足，自动由第一个本地账户转入测试 ETH
  const net = await provider.getNetwork();
  if (net.chainId === 31337n && DEPLOYER_PK) {
    const bal = await provider.getBalance(deployer.address);
    if (bal < (ethers as any).parseEther("50")) {
      const [faucet] = await ethers.getSigners();
      const fundTx = await faucet.sendTransaction({ to: deployer.address, value: (ethers as any).parseEther("500") });
      await fundTx.wait();
      console.log("Funded deployer from faucet:", deployer.address);
    }
  }

  console.log("Deployer:", deployer.address);
  console.log("Config:", {
    totalParcels,
    baseURI,
    initialMintToDeployer,
    fundGameRewardPool,
    basePriceOLT: basePriceOLT || undefined,
    takeoverBps: takeoverBps ?? undefined,
    useMockFHE,
  });

  // ===== 部署 Land =====
  const Land = await ethers.getContractFactory("Land", deployer);
  const land = await Land.deploy(totalParcels, baseURI);
  await land.waitForDeployment();
  console.log("Land:", await land.getAddress());

  const Token = await ethers.getContractFactory("GameToken", deployer);
  const token = await Token.deploy();
  await token.waitForDeployment();
  console.log("Token:", await token.getAddress());

  // 给 game 合约准备奖励池时需要先部署 game，再把代币转入
  const Game = await ethers.getContractFactory("Game", deployer);
  const game = await Game.deploy(await land.getAddress(), await token.getAddress());
  await game.waitForDeployment();
  console.log("Game:", await game.getAddress());

  // 将 Land 的所有权转移给 Game，让 Game 能 safeMint
  const setMinterTx = await land.setMinter(await game.getAddress(), true);
  await setMinterTx.wait();
  console.log("Land minter granted to Game");

  // ===== 同态加密版（可选部署）：本地网络或显式指定使用 Mock =====
  let gameFHEAddr: string;
  if (net.chainId === 31337n || useMockFHE) {
    const GameFHEMock = await ethers.getContractFactory("GameFHEMock", deployer);
    const gameFHE = await GameFHEMock.deploy(await land.getAddress());
    await gameFHE.waitForDeployment();
    gameFHEAddr = await gameFHE.getAddress();
    console.log("GameFHEMock:", gameFHEAddr);
  } else {
    const GameFHE = await ethers.getContractFactory("GameFHE", deployer);
    const gameFHE = await GameFHE.deploy(await land.getAddress());
    await gameFHE.waitForDeployment();
    gameFHEAddr = await gameFHE.getAddress();
    console.log("GameFHE:", gameFHEAddr);
  }

  // 赋予 FHE 合约为 Land 的 minter 权限（便于 buy 铸造）
  const setFheMinter = await land.setMinter(gameFHEAddr, true);
  await setFheMinter.wait();
  console.log("Land minter granted to GameFHE/Mock");

  // 为部署者铸造代币（默认 1,000,000 OLT）
  const mintTx = await token.mint(deployer.address, (ethers as any).parseEther(initialMintToDeployer));
  await mintTx.wait();
  console.log("Minted initial OLT to deployer");

  // 将 OLT 注入 Game 作为奖励池（默认 500,000 OLT）
  const fundTx = await token.transfer(await game.getAddress(), (ethers as any).parseEther(fundGameRewardPool));
  await fundTx.wait();
  console.log("Funded Game reward pool with 500,000 OLT");

  // 可选：调整 Game 的参数
  if (basePriceOLT) {
    const tx = await game.setBasePrice((ethers as any).parseEther(basePriceOLT));
    await tx.wait();
    console.log("Game basePrice updated to", basePriceOLT, "OLT");
  }
  if (typeof takeoverBps === "number" && Number.isFinite(takeoverBps)) {
    const tx = await game.setTakeoverMultiplierBps(takeoverBps);
    await tx.wait();
    console.log("Game takeoverMultiplierBps updated to", takeoverBps);
  }

  // 如果提供了 FHE 组件地址，则配置 GameFHE 的 Coprocessor
  if (net.chainId !== 31337n && !useMockFHE) {
    // 仅非本地链配置 FHE coprocessor
    const { FHE_ACL, FHE_COPROC, FHE_ORACLE, FHE_KMS } = ENV;
    if (FHE_ACL && FHE_COPROC && FHE_KMS && (FHE_ORACLE || String(net.chainId) === "11155111")) {
      const GameFHE = await ethers.getContractAt("GameFHE", gameFHEAddr, deployer);
      let cfgTx;
      if (!FHE_ORACLE && String(net.chainId) === "11155111") {
        // Sepolia: 如果未提供 ORACLE，则使用合约内置常量
        cfgTx = await GameFHE.setCoprocessorConfigSepolia(FHE_ACL, FHE_COPROC, FHE_KMS);
      } else {
        cfgTx = await GameFHE.setCoprocessorConfig(FHE_ACL, FHE_COPROC, FHE_ORACLE, FHE_KMS);
      }
      await cfgTx.wait();
      console.log("Configured FHE coprocessor for GameFHE");
    } else {
      console.log("FHE coprocessor addresses not provided. Skipping configuration.");
    }
  }

  // ===== 写入 deployments/<network>.json
  const fileName = net.chainId === 31337n ? "local.json" : `${net.name || net.chainId}.json`;
  const outPath = path.join(__dirname, "..", "deployments", fileName);
  const outDir = path.dirname(outPath);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const now = new Date().toISOString();
  const json = {
    network: net.name,
    chainId: net.chainId.toString(),
    deployer: deployer.address,
    contracts: {
      Land: await land.getAddress(),
      GameToken: await token.getAddress(),
      Game: await game.getAddress(),
      GameFHE: gameFHEAddr,
    },
    timestamp: now,
    params: {
      totalParcels,
      baseURI,
      initialMintToDeployer,
      fundGameRewardPool,
      basePriceOLT: basePriceOLT || undefined,
      takeoverBps: takeoverBps ?? undefined,
      useMockFHE,
    },
  } as const;
  fs.writeFileSync(outPath, JSON.stringify(json, null, 2));
  console.log("Saved deployments to:", outPath);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});


