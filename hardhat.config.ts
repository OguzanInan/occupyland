import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config();

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "";
const PRIVATE_KEY = process.env.PRIVATE_KEY || "";
const MNEMONIC = process.env.MNEMONIC || process.env.SEED_PHRASE || "";
const ACCOUNT_INDEX = process.env.ACCOUNT_INDEX ? Number(process.env.ACCOUNT_INDEX) : 0;
const SEPOLIA_RPC = process.env.SEPOLIA_RPC || process.env.SEPOLIA_RPC_URL || "";

// 只要设置了 RPC 就注册 sepolia；账户从 DEPLOYER_PRIVATE_KEY/PRIVATE_KEY/MNEMONIC 三选一
const accounts = (DEPLOYER_PRIVATE_KEY || PRIVATE_KEY)
  ? [DEPLOYER_PRIVATE_KEY || PRIVATE_KEY]
  : (MNEMONIC
      ? { mnemonic: MNEMONIC, initialIndex: ACCOUNT_INDEX }
      : []);

const networkExtras = SEPOLIA_RPC
  ? { sepolia: { url: SEPOLIA_RPC, accounts } }
  : ({} as const);

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    hardhat: {},
    ...networkExtras,
  },
  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || "",
  },
};

export default config;


