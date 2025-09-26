import { ethers } from "hardhat";

async function main() {
  const [signer] = await ethers.getSigners();
  console.log("Configurator:", signer.address);

  const GAME_FHE = process.env.GAME_FHE || "0x0BAE65193d1EfbA973337784b6A1eDC1231b216e"; // deployed earlier

  // Default to confirmed Sepolia addresses; can be overridden by .env
  const ACL = process.env.FHE_ACL || "0x687820221192C5B662b25367F70076A37bc79b6c";
  const COPROC = process.env.FHE_COPROC || "0x848B0066793BcC60346Da1F49049357399B8D595";
  const KMS = process.env.FHE_KMS || "0x1364cBBf2cDF5032C47d8226a6f6FBD2AFCDacAC";

  const ORACLE = process.env.FHE_ORACLE || "0x33347831500F1e73f0ccCBb95c9f86B94d7b1123";
  const gameFHE = await ethers.getContractAt("GameFHE", GAME_FHE);
  const tx = await gameFHE.setCoprocessorConfig(ACL, COPROC, ORACLE, KMS);
  console.log("Tx sent:", tx.hash);
  await tx.wait();
  console.log("GameFHE configured on Sepolia.");
}

main().catch((e) => { console.error(e); process.exit(1); });


