type WalletAccount = {
  id:string;
  linkedAccounts:readonly {type:string;chainType?:string}[];
};

export async function ensureOnboardingWallet(
  accountId:string,
  refreshUser:()=>Promise<WalletAccount>,
  createWallet:(options:{createAdditional:false})=>Promise<unknown>,
) {
  async function hasWallet() {
    const account = await refreshUser();
    if (account.id!==accountId) throw new Error('The signed-in account changed.');
    return account.linkedAccounts.some(item=>item.type==='wallet' && item.chainType==='ethereum');
  }

  if (await hasWallet()) return;
  try {
    await createWallet({createAdditional:false});
  } catch (error) {
    // Another device may have completed setup while this request was in flight.
    if (!await hasWallet().catch(()=>false)) throw error;
  }
}
