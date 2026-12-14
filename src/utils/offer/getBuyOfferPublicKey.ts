import { BIP32Interface } from "bip32";
import { getBuyOfferWallet } from "../wallet/getBuyOfferWallet";

/**
 * @description the buyer's escrow key for a Buy Offer. No proof of ownership
 * goes with it: escrow v4 doesn't need one, and the app checks its own key is
 * in the escrow before paying or signing.
 */
export const getBuyOfferPublicKey = (
  wallet: BIP32Interface,
  buyOfferId: string,
) => ({
  publicKey: getBuyOfferWallet(wallet, buyOfferId).publicKey.toString("hex"),
});
