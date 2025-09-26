import { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractsByChainId, getContractsByChainIdAsync } from "./lib/contracts";
import useRelayer from "./hooks/useRelayer";
import "./App.css";

function useEthers() {
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [signer, setSigner] = useState<ethers.Signer | null>(null);
  const [address, setAddress] = useState<string>("");
  const connectingRef = (window as any).__connectingRef || ((window as any).__connectingRef = { current: false });

  const autoConnect = async () => {
    try {
      if (connectingRef.current) return false;
      connectingRef.current = true;
      const p = new ethers.BrowserProvider((window as any).ethereum);
      // 先尝试静默获取已授权账户
      let accounts: string[] = [];
      try { accounts = await p.send("eth_accounts", []); } catch {}
      if (!accounts || accounts.length === 0) {
        // 若无授权则主动请求授权（会触发弹窗）
        try { await p.send("eth_requestAccounts", []); } catch (e: any) {
          // code -32002："already pending"，忽略
          if (e?.code !== -32002) { throw e; }
        }
      }
      const s = await p.getSigner();
      setProvider(p);
      setSigner(s);
      setAddress(await s.getAddress());
      return true;
    } catch {
      return false;
    }
    finally { connectingRef.current = false; }
  };

  const reconnect = async () => {
    if (!window.ethereum) return;
    const p = new ethers.BrowserProvider(window.ethereum as any);
    const accounts = await p.send("eth_accounts", []);
    if (!accounts || accounts.length === 0) return;
    const s = await p.getSigner();
    setProvider(p);
    setSigner(s);
    setAddress(await s.getAddress());
  };

  const connect = async () => {
    if (!window.ethereum) throw new Error("请先安装 MetaMask");
    const p = new ethers.BrowserProvider(window.ethereum as any);
    await p.send("eth_requestAccounts", []);
    const s = await p.getSigner();
    setProvider(p);
    setSigner(s);
    setAddress(await s.getAddress());
  };

  useEffect(() => {
    const eth: any = (window as any).ethereum;
    if (!eth) return;
    const onAccountsChanged = async (accs: string[]) => {
      if (!accs || accs.length === 0) {
        setProvider(null); setSigner(null); setAddress("");
        return;
      }
      await reconnect();
    };
    const onChainChanged = async () => {
      await reconnect();
    };
    eth.on?.("accountsChanged", onAccountsChanged);
    eth.on?.("chainChanged", onChainChanged);
    return () => {
      eth.removeListener?.("accountsChanged", onAccountsChanged);
      eth.removeListener?.("chainChanged", onChainChanged);
    };
  }, []);

  return { provider, signer, address, connect, reconnect, autoConnect };
}

export default function App() {
  const { provider, signer, address, connect, autoConnect } = useEthers();
  const { instance: relayer } = useRelayer();

  const [tokenId, setTokenId] = useState<number>(1);
  const [loading, setLoading] = useState<string>("");
  const [message, setMessage] = useState<string>("");
  const [amount, setAmount] = useState<string>("100000000"); // 1e6 精度
  // 仅保留本地交互界面

  // 本地模式：Game/Token 状态
  const [priceWei, setPriceWei] = useState<bigint>(0n);
  const [oltBalanceWei, setOltBalanceWei] = useState<bigint>(0n);
  const [allowanceWei, setAllowanceWei] = useState<bigint>(0n);
  const [landAddress, setLandAddress] = useState<string>("");
  const [totalParcels, setTotalParcels] = useState<number>(0);
  const [owners, setOwners] = useState<Record<number, string>>({});
  const [prices, setPrices] = useState<Record<number, string>>({});
  // 当前网络 ID 若有需要可扩展为状态；本实现未直接使用
  const [contracts, setContracts] = useState<ReturnType<typeof getContractsByChainId> | null>(null);
  const [debugNet, setDebugNet] = useState<string>("");

  // ===== 网络切换助手（仅确保本地链） =====
  const LOCAL = { hex: "0x7A69", dec: 31337n, rpc: "http://127.0.0.1:8545", name: "Localhost 8545" } as const;

  // ===== 错误翻译 =====
  const extractReason = (err: any): string => {
    const raw = err?.shortMessage || err?.message || err?.reason || err?.error?.message || err?.info?.error?.message || "";
    // ethers v6 ProviderError 里常见格式："execution reverted: occupied"
    const m1 = /execution reverted(?::| with reason string)?\s*:?\s*"?([\w\s-:]+)"?/i.exec(raw);
    if (m1 && m1[1]) return m1[1].trim();
    const m2 = /revert(?:ed)?:?\s*([\w\s-]+)/i.exec(raw);
    if (m2 && m2[1]) return m2[1].trim();
    return raw;
  };

  const humanizeError = (err: any, action: string): string => {
    const r = (extractReason(err) || "").toLowerCase();
    if (r.includes("occupied")) return "该土地已被占用，无法重复购买";
    if (r.includes("self")) return "你已经拥有该土地，无法占领自己";
    if (r.includes("invalid id")) return "Token ID 无效";
    if (r.includes("not minted")) return "该土地尚未铸造";
    if (r.includes("not owner")) return "你不是该土地的拥有者";
    if (r.includes("insufficient allowance")) return "授权额度不足，请先点击“授权 OLT（Max）”";
    if (r.includes("pay fail")) return "支付失败：余额不足或未授权";
    if (r.includes("transfer amount exceeds balance")) return "余额不足";
    if (r.includes("user rejected")) return "已取消交易";
    // Fallback
    return err?.shortMessage || err?.message || `操作失败（${action}）`;
  };

  const isBusy = loading !== "";

  const formatAddress = (addr: string) => {
    if (!addr) return "";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  // ===== 合约助手 =====
  const getGame = async () => {
    if (!provider) throw new Error("Provider 未就绪，请先连接钱包");
    if (!contracts?.Game) throw new Error("当前网络未部署 Game（本地 UI 功能不可用）");
    const s = await provider.getSigner();
    return new ethers.Contract(
      contracts.Game.address,
      contracts.Game.abi,
      s
    ) as any;
  };

  const getToken = async () => {
    if (!provider) throw new Error("Provider 未就绪，请先连接钱包");
    if (!contracts?.GameToken) throw new Error("当前网络未部署 GameToken（本地 UI 功能不可用）");
    const s = await provider.getSigner();
    return new ethers.Contract(
      contracts.GameToken.address,
      contracts.GameToken.abi,
      s
    ) as any;
  };

  const getLand = async () => {
    if (!provider) throw new Error("Provider 未就绪，请先连接钱包");
    const s = await provider.getSigner();
    let addr = contracts?.Land.address as string;
    // 若存在 Game，则优先从 Game 读取 Land 地址以保持一致
    if (contracts?.Game) {
      try {
        const g = await getGame();
        addr = await g.land();
      } catch {}
    }
    if (!landAddress && addr) setLandAddress(addr);
    return new ethers.Contract(addr, (contracts as any).Land.abi, s) as any;
  };

  const getFHE = async () => {
    if (!provider) throw new Error("Provider 未就绪，请先连接钱包");
    const s = await provider.getSigner();
    const net = await provider.getNetwork();
    const isLocal = net.chainId === LOCAL.dec;
    const addr = isLocal && (contracts as any)?.GameFHEMock?.address
      ? (contracts as any).GameFHEMock.address
      : (contracts as any)?.GameFHE.address;
    return new ethers.Contract(addr, (contracts as any).GameFHE.abi as any, s) as any;
  };

  const refreshLocalInfo = async () => {
    if (!address) return;
    try {
      const [game, token] = await Promise.all([getGame(), getToken()]);
      const [price, bal, alw] = await Promise.all([
        game.priceToBuy(tokenId) as Promise<bigint>,
        token.balanceOf(address) as Promise<bigint>,
        token.allowance(address, (contracts as any)?.Game?.address) as Promise<bigint>,
      ]);
      setPriceWei(price);
      setOltBalanceWei(bal);
      setAllowanceWei(alw);
    } catch (e) {}
  };

  const refreshGrid = async () => {
    try {
      if (!provider) { setMessage("Provider 未就绪，请先连接钱包"); return; }
      if (!contracts?.Land?.address) { setMessage("当前网络未配置 Land 合约地址"); return; }
      const landAddr = (contracts as any).Land.address as string;
      const landCode = await provider.getCode(landAddr);
      if (!landCode || landCode === "0x") { setMessage(`Land 地址未部署合约：${landAddr}`); setTotalParcels(0); return; }
      const land = await getLand();
      let game: any = null;
      if (contracts?.Game) {
        try {
          const gameAddr = (contracts as any).Game.address as string;
          const gameCode = await provider.getCode(gameAddr);
          if (!gameCode || gameCode === "0x") {
            setMessage(`Game 地址未部署合约：${gameAddr}（价格将不显示）`);
          } else {
            game = await getGame();
          }
        } catch {}
      }
      const total: bigint = await land.totalParcels();
      const totalNum = Number(total);
      setTotalParcels(totalNum);
      const newOwners: Record<number, string> = {};
      const newPrices: Record<number, string> = {};
      for (let i = 1; i <= totalNum; i++) {
        let owner = "";
        try {
          owner = await land.ownerOfOrZero(i);
        } catch {
          try { owner = await land.ownerOf(i); } catch { owner = ""; }
        }
        newOwners[i] = owner && owner !== "0x0000000000000000000000000000000000000000" ? owner : "";
        if (game) {
          try {
            const p: bigint = await game.priceToBuy(i);
            newPrices[i] = ethers.formatEther(p);
          } catch {}
        }
      }
      setOwners(newOwners);
      setPrices(newPrices);
      if (!totalNum) {
        setMessage("未加载到地块信息，请确认部署与地址配置");
      } else {
        setMessage("");
      }
    } catch (e) {}
  };

  useEffect(() => {
    (async () => {
      try {
        await autoConnect();
      } catch {}
    })();
  }, []);

  // 根据网络动态选择合约地址与 ABI（优先读取 deployments/*.json，失败回退内置映射）
  useEffect(() => {
    (async () => {
      try {
        if (!provider) return;
        const net = await provider.getNetwork();
        const cfg = await getContractsByChainIdAsync(net.chainId);
        setContracts(cfg);
        try {
          setDebugNet(`chainId=${net.chainId.toString()} | Land=${(cfg as any)?.Land?.address || "-"}`);
        } catch { setDebugNet(""); }
      } catch {}
    })();
  }, [provider]);

  // 合约地址就绪后自动刷新地块（仅当映射已就绪且地址存在时）
  useEffect(() => {
    (async () => {
      try {
        if (!address || !contracts || !(contracts as any)?.Land?.address) return;
        await refreshGrid();
      } catch {}
    })();
  }, [contracts, address]);
  
  useEffect(() => { refreshLocalInfo(); }, [address, tokenId]);

  const encryptOrMock = async (value: bigint) => {
    const net = await provider!.getNetwork();
    const isLocal = net.chainId === LOCAL.dec;
    if (!isLocal && relayer && address && contracts?.GameFHE?.address) {
      const input = relayer.createEncryptedInput(contracts.GameFHE.address, address).add64(value).encrypt();
      return { handle: input?.handles?.[0], proof: input?.inputProof };
    }
    // 本地：mock，将数值编码到 bytes32，proof 为空
    const handle = ethers.toBeHex(value, 32);
    return { handle, proof: "0x" };
  };

  const onBuy = async () => {
    try {
      setLoading("buy");
      setMessage("");
      if (!signer) throw new Error("请先连接钱包");
      const fhe = await getFHE();
      const v = BigInt(amount || "0");
      const { handle, proof } = await encryptOrMock(v);
      if (!handle) throw new Error("加密输入失败");
      const tx = await fhe.buy(handle, tokenId, proof);
      await tx.wait();
      setMessage("购买成功");
      await refreshLocalInfo(); await refreshGrid();
    } catch (e: any) {
      setMessage(humanizeError(e, "购买"));
    } finally {
      setLoading("");
    }
  };

  const onTakeover = async () => {
    try {
      setLoading("takeover");
      setMessage("");
      if (!signer) throw new Error("请先连接钱包");
      const fhe = await getFHE();
      const v = BigInt(amount || "0");
      const { handle, proof } = await encryptOrMock(v);
      if (!handle) throw new Error("加密输入失败");
      const tx = await fhe.takeover(handle, tokenId, proof);
      await tx.wait();
      setMessage("占领成功");
      await refreshLocalInfo(); await refreshGrid();
    } catch (e: any) {
      setMessage(humanizeError(e, "占领"));
    } finally {
      setLoading("");
    }
  };

  const onClaim = async () => {
    try {
      setLoading("claim");
      setMessage("");
      if (!signer) throw new Error("请先连接钱包");
      const fhe = await getFHE();
      const tx = await fhe.claim(tokenId);
      await tx.wait();
      setMessage("领取成功");
      await refreshLocalInfo(); await refreshGrid();
    } catch (e: any) {
      setMessage(humanizeError(e, "领取"));
    } finally {
      setLoading("");
    }
  };

  // 不再提供解密接口

  return (
    <div className="app">
      <header className="nav">
        <div className="brand">
          <div className="brand-mark" />
          <div className="brand-text">
            <h1>OccupyLand</h1>
          </div>
        </div>
        <div className="nav-actions">
          <div className="status"></div>
          {address ? (
            <button className="btn btn-outline" disabled>
              {formatAddress(address)}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={connect}>连接钱包</button>
          )}
        </div>
      </header>

      <main className="container main-layout">
        <section className="card sidebar">
          <h2 className="card-title">交互</h2>
          <p className="card-subtitle">对接 `Game` 与 `GameToken`，单位 OLT（18 位）。</p>

          <div className="grid">
            <div className="form-group">
              <label className="label">Token ID</label>
              <input
                className="input"
                type="number"
                value={tokenId}
                onChange={(e) => setTokenId(parseInt(e.target.value || "0", 10))}
                placeholder="输入土地 Token ID"
              />
            </div>
            <div className="form-group">
              <label className="label">加密金额（1e6 精度）</label>
              <input
                className="input"
                type="number"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="例如：100000000 表示 100"
              />
            </div>
            {contracts?.Game && (
              <div className="form-group">
                <label className="label">当前价格</label>
                <input className="input" readOnly value={`${ethers.formatEther(priceWei || 0n)} OLT`} />
              </div>
            )}
          </div>

          {contracts?.Game && contracts?.GameToken && (
            <div className="grid">
              <div className="form-group">
                <label className="label">我的 OLT 余额</label>
                <input className="input" readOnly value={`${ethers.formatEther(oltBalanceWei || 0n)} OLT`} />
              </div>
              <div className="form-group">
                <label className="label">授权额度（给 Game）</label>
                <input className="input" readOnly value={`${ethers.formatEther(allowanceWei || 0n)} OLT`} />
              </div>
            </div>
          )}

          <div className="actions">
            {contracts?.Game && contracts?.GameToken && (
              <button className="btn" onClick={async () => {
                try {
                  setLoading("approve"); setMessage("");
                  const token = await getToken();
                  const tx = await token.approve((contracts as any).Game.address, ethers.MaxUint256);
                  await tx.wait();
                  setMessage("授权成功");
                  await refreshLocalInfo();
                } catch (e: any) { setMessage(e?.message || String(e)); } finally { setLoading(""); }
              }} disabled={isBusy}>
                {loading === "approve" && <span className="spinner" />}授权 OLT（Max）
              </button>
            )}
            <button className="btn btn-primary" onClick={onBuy} disabled={isBusy}>
              {loading === "buy" && <span className="spinner" />}购买
            </button>
            <button className="btn btn-warning" onClick={onTakeover} disabled={isBusy}>
              {loading === "takeover" && <span className="spinner" />}占领
            </button>
            <button className="btn btn-success" onClick={onClaim} disabled={isBusy}>
              {loading === "claim" && <span className="spinner" />}领取奖励
            </button>
            <button className="btn" onClick={async () => { setLoading("refresh"); await refreshLocalInfo(); await refreshGrid(); setLoading(""); }} disabled={isBusy}>
              {loading === "refresh" && <span className="spinner" />}刷新
            </button>
          </div>

          {message && (
            <div className="alert" role="status">{message}{debugNet ? ` ｜ ${debugNet}` : ""}</div>
          )}
        </section>

        <section className="card content-scroll">
          <h2 className="card-title">地图</h2>
          <p className="card-subtitle">展示全部土地（{totalParcels || 0} 块）。点击卡片可快速填入 Token ID。</p>

          <div className="grid" style={{ gridTemplateColumns: "repeat(10, 1fr)" }}>
            {Array.from({ length: totalParcels || 0 }, (_, i) => i + 1).map((id) => {
              const owner = owners[id] || "";
              const price = prices[id] || "0";
              const short = owner ? `${owner.slice(0, 6)}...${owner.slice(-4)}` : "未铸造";
              return (
                <button key={id} className="card" style={{ textAlign: "left" }} onClick={() => setTokenId(id)}>
                  <h3 className="card-title">地块 #{id}</h3>
                  <div className="card-subtitle">价格：{price} OLT</div>
                  <div className="card-subtitle">所有者：{short}</div>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>Powered by ethers v6</span>
      </footer>
    </div>
  );
}
