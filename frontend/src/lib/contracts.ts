import GameFHE from "../../../artifacts/contracts/GameFHE.sol/GameFHE.json";
import Game from "../../../artifacts/contracts/Game.sol/Game.json";
import GameToken from "../../../artifacts/contracts/Token.sol/GameToken.json";
import Land from "../../../artifacts/contracts/Land.sol/Land.json";

export const ABIS = {
  GameFHE: (GameFHE as any).abi,
  Game: (Game as any).abi,
  GameToken: (GameToken as any).abi,
  Land: (Land as any).abi,
} as const;

// 按链 ID 管理地址（可根据部署更新）
const ADDRESSES: Record<string, {
  GameFHE: string;
  GameFHEMock?: string;
  Game?: string;
  GameToken?: string;
  Land: string;
}> = {
  // 本地 31337：来自 deployments/local.json
  "31337": {
    GameFHE: "0x0777DBe3E4a1781F467A456aE589878556601457",
    GameFHEMock: "0x0777DBe3E4a1781F467A456aE589878556601457",
    Game: "0x1489eA81CBEDd53a8Eb1a95E99AF8EB5683b3330",
    GameToken: "0xdB94B6E81E0b9F0874ABa5F4F8258c31A9b97Ce8",
    Land: "0x1Da1e5EE07AD91E402BD4Fc14773f7a4caa6b2ad",
  },
  // Sepolia：来自 deployments/sepolia.json（示例值，需与实际部署一致）
  "11155111": {
    GameFHE: "0x0C8E79F3534B00D9a3D4a856B665Bf4eBC22f2ba",
    Land: "0x959922bE3CAee4b8Cd9a407cc3ac1C251C2007B1",
    Game: "0xe1Aa25618fA0c7A1CFDab5d6B456af611873b629",
    GameToken: "0x8ce361602B935680E8DeC218b820ff5056BeB7af",
  },
};

export function getContractsByChainId(chainId: bigint) {
  const key = String(chainId);
  const cfg = ADDRESSES[key] || ADDRESSES["11155111"]; // 默认指向 Sepolia
  return {
    GameFHE: { address: cfg.GameFHE, abi: ABIS.GameFHE },
    GameFHEMock: { address: (cfg.GameFHEMock || cfg.GameFHE), abi: ABIS.GameFHE },
    Game: cfg.Game ? { address: cfg.Game, abi: ABIS.Game } : undefined,
    GameToken: cfg.GameToken ? { address: cfg.GameToken, abi: ABIS.GameToken } : undefined,
    Land: { address: cfg.Land, abi: ABIS.Land },
  } as const;
}

// 动态从根目录 deployments/*.json 读取地址，读取失败时回退到内置映射
// Vite 5: `as: 'raw'` 已弃用，改为 { query: '?raw', import: 'default' }
const DEPLOYMENT_LOADERS: Record<string, () => Promise<string>> = import.meta.glob(
  "../../../deployments/*.json",
  { query: "?raw", import: "default" }
) as any;

type ResolvedContracts = ReturnType<typeof getContractsByChainId>;

export async function getContractsByChainIdAsync(chainId: bigint): Promise<ResolvedContracts> {
  const key = String(chainId);
  const target = key === "31337" ? "local.json" : (key === "11155111" ? "sepolia.json" : "sepolia.json");
  const relPath = `../../../deployments/${target}`;
  try {
    const loader = DEPLOYMENT_LOADERS[relPath];
    if (!loader) throw new Error("deployment file not bundled");
    const raw = await loader();
    const json = JSON.parse(raw);
    const c = json?.contracts || {};
    const cfg = {
      GameFHE: c.GameFHE,
      GameFHEMock: undefined,
      Game: c.Game,
      GameToken: c.GameToken,
      Land: c.Land,
    } as const;
    if (!cfg.GameFHE || !cfg.Land) throw new Error("incomplete contracts");
    return {
      GameFHE: { address: cfg.GameFHE, abi: ABIS.GameFHE },
      GameFHEMock: { address: (cfg.GameFHEMock || cfg.GameFHE), abi: ABIS.GameFHE },
      Game: cfg.Game ? { address: cfg.Game, abi: ABIS.Game } : undefined,
      GameToken: cfg.GameToken ? { address: cfg.GameToken, abi: ABIS.GameToken } : undefined,
      Land: { address: cfg.Land, abi: ABIS.Land },
    } as const;
  } catch {
    return getContractsByChainId(chainId);
  }
}

