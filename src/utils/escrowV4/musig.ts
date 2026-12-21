import ecc from "@bitcoinerlab/secp256k1";
import { MuSigFactory } from "@brandonblack/musig";
import { createCrypto } from "@brandonblack/musig/adapters/secp256k1";

/** MuSig2 (BIP-327), backed by the app's secp256k1 */
export const musig = MuSigFactory(createCrypto(ecc));
