import { createEscrowSecret } from "../escrowV4/escrowSecret";
import { peachAPI } from "../peachAPI";
import { getWallet } from "../wallet/getWallet";
import { getBuyOfferPublicKey } from "./getBuyOfferPublicKey";
import { submitBuyOfferInstantTradeSignature } from "./submitBuyOfferInstantTradeSignature";

// 403: the action was closed. "already submitted": the key is set or the offer
// is no longer active. Either way the user has nothing left to do.
const ALREADY_HANDLED_ERRORS = ["FORBIDDEN", "Public key already submitted"];

/** a Buy Offer created on desktop is declared by the phone too */
const declareInstantTrade = async (buyOfferId: string) => {
  const { result: buyOffer } =
    await peachAPI.private.peach069.getBuyOfferById({ buyOfferId });
  if (!buyOffer || buyOffer.instantTradeSignature) return;
  await submitBuyOfferInstantTradeSignature({
    buyOfferId,
    isInstantTrade: !!buyOffer.instantTradeCriteria,
  });
};

/**
 * @description approves a Buy Offer created on desktop, with the same key the
 * mobile flow would have used for that offer.
 * @returns false if the action had already been handled
 */
export const completeSubmitBuyOfferProofAction = async ({
  id,
  buyOfferId,
}: {
  id: string;
  buyOfferId: string;
}) => {
  const { error: err } =
    await peachAPI.private.peach069.postMobilePendingActionSubmitBuyOfferProof({
      id,
      ...getBuyOfferPublicKey(getWallet(), buyOfferId),
      ...(await createEscrowSecret({ buyOfferId })),
    });
  if (!err) {
    await declareInstantTrade(buyOfferId);
    return true;
  }
  if (ALREADY_HANDLED_ERRORS.includes(err.error)) return false;

  throw new Error(err.error, { cause: err.details });
};
