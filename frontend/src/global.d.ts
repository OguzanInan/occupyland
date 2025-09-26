import type { FhevmInstance, FhevmInstanceConfig, KMSInput, TFHEInput } from "@zama-fhe/relayer-sdk/web";

declare global {
  interface Window {
    ethereum?: any;
    relayerSDK?: {
      initSDK: (opts?: { tfheParams?: TFHEInput; kmsParams?: KMSInput; thread?: number }) => Promise<boolean>;
      createInstance: (config: FhevmInstanceConfig) => Promise<FhevmInstance>;
      SepoliaConfig: FhevmInstanceConfig;
      [key: string]: any;
    };
  }
}

export {};
