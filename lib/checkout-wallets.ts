export function checkoutWallets<T extends {address:string}>(
  linkedAddresses:string[], connectedWallets:T[], choice:string, signingRequired:boolean,
) {
  const linked = new Map(linkedAddresses.map(address=>[address.toLowerCase(),address]));
  const connected = connectedWallets.filter(wallet=>linked.has(wallet.address.toLowerCase()));
  const addresses = signingRequired ? connected.map(wallet=>wallet.address) : [...linked.values()];
  const connectedChoice = connected[0]?.address.toLowerCase();
  const recipient = addresses.find(address=>address.toLowerCase() === choice.toLowerCase())
    ?? addresses.find(address=>address.toLowerCase() === connectedChoice) ?? addresses[0];
  const wallet = connected.find(item=>item.address.toLowerCase() === recipient?.toLowerCase());
  return {addresses,recipient,wallet};
}
