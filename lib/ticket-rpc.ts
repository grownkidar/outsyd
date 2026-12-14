export function alchemyBaseHost(chainId:number) {
  if (chainId === 8453) return 'base-mainnet.g.alchemy.com';
  if (chainId === 84532) return 'base-sepolia.g.alchemy.com';
}

export function resolveTicketRpc(chainId:number,explicitUrl?:string,alchemyKey?:string) {
  const host = alchemyBaseHost(chainId);
  const key = alchemyKey?.trim();
  return explicitUrl?.trim() || (host && key ? `https://${host}/v2/${encodeURIComponent(key)}` : undefined);
}
