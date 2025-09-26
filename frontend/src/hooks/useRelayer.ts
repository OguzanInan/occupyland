import { useEffect, useState } from "react";
import { initSDK, createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/web";

export default function useRelayer() {
  const [instance, setInstance] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        // 如果是本地链，则不初始化 Relayer，交给前端 mock
        const eth: any = (window as any).ethereum;
        let chainId = "";
        try { chainId = await eth?.request?.({ method: "eth_chainId" }); } catch {}
        if (chainId && chainId.toLowerCase() === "0x7a69") {
          if (mounted) setInstance(null);
          return;
        }
        // 基于 Vite BASE_URL 适配 GitHub Pages 子路径
        const base = (import.meta as any).env?.BASE_URL || "/";
        const tfheUrl = new URL("tfhe_bg.wasm", base).toString();
        const kmsUrl = new URL("kms_lib_bg.wasm", base).toString();
        await initSDK({ tfheParams: tfheUrl, kmsParams: kmsUrl } as any);
        const inst = await createInstance(SepoliaConfig);
        if (mounted) setInstance(inst);
      } catch (e: any) {
        console.error("Relayer init error", e);
        setError(e?.message || String(e));
      }
    })();
    return () => { mounted = false; };
  }, []);

  return { instance, error };
}
