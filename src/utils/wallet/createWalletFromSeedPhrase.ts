import { bip32 } from "./bip32";
import * as bip39 from "bip39";
import { Network } from "bitcoinjs-lib";

/**
 * @deprecated
 */
export const createWalletFromSeedPhrase = (
  mnemonic: string,
  network: Network,
): PeachWallet => {
  const seed = bip39.mnemonicToSeedSync(mnemonic);
  return {
    wallet: bip32.fromSeed(seed, network),
    mnemonic,
  };
};
