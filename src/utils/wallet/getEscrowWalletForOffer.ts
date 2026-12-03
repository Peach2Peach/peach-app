import { isValidOldOfferIdDeclaration } from "../offer/isValidOldOfferIdDeclaration";
import { getEscrowWallet } from "./getEscrowWallet";
import { getLegacyEscrowWallet } from "./getLegacyEscrowWallet";
import { getWallet } from "./getWallet";

/**
 * @description derives the escrow key of a sell offer. A republished offer
 * uses the key of the original (oldOfferId), but only if the seller signed that
 * oldOfferId when republishing: otherwise throws INVALID_OLD_OFFER_ID, so
 * nothing gets signed with the key of another offer.
 * @deprecated
 */
export const getEscrowWalletForOffer = async (offer: SellOffer) => {
  if (!(await isValidOldOfferIdDeclaration(offer)))
    throw new Error("INVALID_OLD_OFFER_ID");

  const index = offer.oldOfferId || offer.id;
  const escrowWallet = getEscrowWallet(
    getWallet(),
    index,
    offer.derivationPathVersion,
  );

  if (escrowWallet.publicKey.toString("hex") === offer.publicKey)
    return escrowWallet;

  if (offer.derivationPathVersion) {
    throw Error("didnt find correct private key for offer");
  }

  return getLegacyEscrowWallet(getWallet(), index);
};
