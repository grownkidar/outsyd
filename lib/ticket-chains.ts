import { base,baseSepolia,mainnet,sepolia } from 'viem/chains';

const chains = [mainnet,sepolia,base,baseSepolia];

export function ticketChain(id:string|number|undefined) {
  return chains.find(chain=>chain.id===Number(id ?? sepolia.id));
}

export function ticketChainMatchesMode(id:number,test:boolean,allowLiveBaseSepolia=false) {
  return test ? id===sepolia.id || id===baseSepolia.id : id===mainnet.id || id===base.id || (allowLiveBaseSepolia && id===baseSepolia.id);
}

export function ticketExplorer(chainId:number,contract:string,token:string) {
  const chain = ticketChain(chainId);
  if (!chain) return null;
  return {
    name:chain.id===base.id || chain.id===baseSepolia.id ? 'BaseScan' : 'Etherscan',
    url:`${chain.blockExplorers.default.url}/nft/${contract}/${token}`,
  };
}
